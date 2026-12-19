.PHONY: db stop dev ui test check build
db:
	@mkdir -p .local
	@test -s .local/db.env || (umask 077; printf 'MAP_LOCAL_PASSWORD=%s\n' "$$(openssl rand -hex 24)" > .local/db.env)
	docker compose --env-file .local/db.env up -d --wait db
stop:
	docker compose --env-file .local/db.env down
ui:
	cd ui && npm ci && npm run build
build: ui
	go build -o bin/itmo-map ./cmd/itmo-map
dev: db build
	./scripts/local serve --demo
test: db
	./scripts/local test
check:
	test -z "$$(gofmt -l cmd internal)"
	go vet ./...
	go test ./...
	cd ui && npm test && npm run build
