.PHONY: db stop dev prefix ui test check build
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
# The demo under /map/ behind a proxy that strips the prefix; its UI is built beside ui/dist.
prefix: db
	cd ui && npm ci && MAP_BASE=/map/ npm run build -- --outDir ../.local/ui-map --emptyOutDir
	go build -o bin/itmo-map ./cmd/itmo-map
	MAP_BASE=/map/ MAP_UI=.local/ui-map node scripts/prefix.mjs
test: db
	./scripts/local test
check:
	test -z "$$(gofmt -l cmd internal)"
	go vet ./...
	go test ./...
	cd ui && npm test && npm run build
