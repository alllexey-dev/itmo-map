# The map as one image: the UI built for MAP_BASE and the Go service. All checks but the database ones run here.
FROM node:24-alpine AS ui
WORKDIR /ui
COPY ui/package.json ui/package-lock.json ./
COPY ui/vendor ./vendor
RUN npm ci --no-audit --no-fund
COPY ui/ ./
ARG MAP_BASE=/
ENV MAP_BASE=$MAP_BASE
RUN npm test && npm run build

FROM golang:1.26-alpine AS service
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal
RUN go vet ./... && go test ./... && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /itmo-map ./cmd/itmo-map

FROM alpine:3.22
RUN apk add --no-cache ca-certificates
COPY --from=service /itmo-map /usr/local/bin/itmo-map
COPY --from=ui /ui/dist /ui
ENV MAP_UI=/ui MAP_OUTPUT=/data/app/v2
USER 1000:1000
EXPOSE 8080
ENTRYPOINT ["itmo-map"]
CMD ["serve", "-addr", "0.0.0.0:8080"]
