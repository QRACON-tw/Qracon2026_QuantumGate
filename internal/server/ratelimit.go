package server

import (
	"context"
	"errors"
	"time"

	"github.com/redis/go-redis/v9"
)

// hit counts one request in a fixed window: INCR + EXPIRE NX in one MULTI.
// It reports whether the count is still within limit. Redis errors fail closed.
func (s *Server) hit(ctx context.Context, kind, id string, limit int64, window time.Duration) (bool, error) {
	key := "qgate:rl:" + kind + ":" + id
	pipe := s.Redis.TxPipeline()
	incr := pipe.Incr(ctx, key)
	pipe.ExpireNX(ctx, key, window)
	if _, err := pipe.Exec(ctx); err != nil {
		return false, err
	}
	return incr.Val() <= limit, nil
}

// over reports whether a failure counter has already reached limit (no increment).
func (s *Server) over(ctx context.Context, kind, id string, limit int64) (bool, error) {
	n, err := s.Redis.Get(ctx, "qgate:rl:"+kind+":"+id).Int64()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return false, nil
		}
		return false, err
	}
	return n >= limit, nil
}
