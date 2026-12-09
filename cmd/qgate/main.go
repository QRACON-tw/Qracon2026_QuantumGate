// Command qgate serves /api/qgate/* for the logic-gate island.
//
//	qgate              serve (migrates first when MIGRATE_DATABASE_URL is set)
//	qgate migrate      apply migrations with MIGRATE_DATABASE_URL and exit
//	qgate init-secret  create qr_secret if missing (MIGRATE_DATABASE_URL;
//	                   QGATE_SECRET imports the secret printed cards already use)
package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/redis/go-redis/v9"

	"qracon-quantumgate/internal/server"
	"qracon-quantumgate/migrations"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func openDB(env string) (*sql.DB, error) {
	url := os.Getenv(env)
	if url == "" {
		return nil, fmt.Errorf("%s is required", env)
	}
	db, err := sql.Open("pgx", url)
	if err != nil {
		return nil, fmt.Errorf("%s is invalid", env)
	}
	db.SetMaxOpenConns(20)
	db.SetConnMaxIdleTime(5 * time.Minute)
	return db, nil
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	cmd := ""
	if len(os.Args) > 1 {
		cmd = os.Args[1]
	}
	if cmd == "migrate" || cmd == "init-secret" || os.Getenv("MIGRATE_DATABASE_URL") != "" {
		mdb, err := openDB("MIGRATE_DATABASE_URL")
		if err != nil {
			return err
		}
		if err := server.Migrate(ctx, mdb, migrations.FS); err != nil {
			return err
		}
		if cmd == "init-secret" {
			created, err := server.InitSecret(ctx, mdb, os.Getenv("QGATE_SECRET"))
			if err != nil {
				return err
			}
			log.Printf("qr_secret created=%v", created)
		}
		mdb.Close()
		if cmd != "" {
			return nil
		}
	}

	db, err := openDB("DATABASE_URL")
	if err != nil {
		return err
	}
	defer db.Close()
	ropt, err := redis.ParseURL(os.Getenv("REDIS_URL"))
	if err != nil {
		return errors.New("REDIS_URL is required and must be valid")
	}
	rdb := redis.NewClient(ropt)
	defer rdb.Close()
	origins, err := server.ParseAllowedOrigins(os.Getenv("CORS_ALLOWED_ORIGINS"))
	if err != nil {
		return err
	}
	proxies, err := server.ParseTrustedProxyCIDRs(os.Getenv("TRUSTED_PROXY_CIDRS"))
	if err != nil {
		return err
	}
	ipKey := os.Getenv("IP_HASH_KEY")
	if len(ipKey) < 32 {
		return errors.New("IP_HASH_KEY must be at least 32 characters")
	}
	addr := os.Getenv("LISTEN_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8090"
	}
	s := &server.Server{DB: db, Redis: rdb, AllowedOrigins: origins, TrustedProxies: proxies, IPHashKey: []byte(ipKey)}
	srv := &http.Server{Addr: addr, Handler: s.Handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second}
	errc := make(chan error, 1)
	go func() { errc <- srv.ListenAndServe() }()
	log.Printf("qgate listening on %s", addr)
	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	shut, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return srv.Shutdown(shut)
}
