FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal
COPY migrations ./migrations
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /qgate ./cmd/qgate

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /qgate /qgate
ENV LISTEN_ADDR=0.0.0.0:8090
EXPOSE 8090
USER nonroot
ENTRYPOINT ["/qgate"]
