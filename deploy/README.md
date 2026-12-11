# LeStreaming server

Run from the checkout root at `/opt/lestreaming`:

```sh
umask 077
cp deploy/.env.example .env
chmod 600 .env
# Fill .env with separate generated values; keep a protected copy of SECRETS_KEY for restores.
docker compose --env-file .env -f deploy/docker-compose.yml up -d --build
docker compose --env-file .env -f deploy/docker-compose.yml exec api node dist/cli/create-admin.js owner
```

Run the provisioning command in a private terminal: it prints credentials once and revokes existing sessions for that admin. Sessions and credentials are isolated between the public and admin origins. Set Cloudflare Access on the admin hostname and allow only the owner's email; then merge the ingress snippet before the catch-all, validate, configure DNS, and restart `cloudflared` during the planned deployment.

Backups are taken at 03:30 UTC and the newest seven successful dumps are retained. The encrypted rows are not recoverable without the original `SECRETS_KEY`. Backups themselves also contain account data; protect them and test restoration before relying on them.

`CF-Connecting-IP` is accepted only when the API receives the connection from `127.0.0.1`. Verify the socket peer on the deployment host: Docker port forwarding can present the bridge gateway instead, in which case the app safely ignores the header but clients share that IP's login limit. Do not widen header trust to fix it; arrange a trusted loopback hop or enforce per-client throttling at the edge before exposing the service.

Local checks: `cd server && npm ci && npm run typecheck && npm test && npm run build`. The DB suite uses a disposable Postgres 16 container, and only those tests skip if the Docker daemon is unavailable.
