# LeStreaming accounts, web version and admin panel — architecture (contract)

Branch `feature/accounts-web`. This file is the contract every work package follows. Types: `src/shared/account.ts`, `src/shared/sync.ts`, `src/shared/ipc.ts` (LeApi additions under "Account & sync").

## Decisions (approved by the owner)
- Database: **Postgres 16** in its own container on an internal Docker network (no published port). The existing MySQL is not touched.
- Desktop local copy: the **existing jsonStore files** (atomic writes, corruption copy) + a persistent **outbox** (`outbox.json`). No SQLite.
- The desktop app **always requires login**. First launch on a PC needs the server; afterwards the last session opens offline with the local copy.
- "Impostazioni" moves **only** into the account menu (top nav: Home, Libreria; right: search, Aiuto, account button).
- Server: Node 22 + TypeScript + Fastify, port **127.0.0.1:4100**, published by Cloudflare Tunnel as `bunker.arsenale.uk` (app + `/api`) and `admin.arsenale.uk` (admin).

## Repository layout
```
src/core/        Electron-free logic shared by desktop main and server: addons (registry over a store interface, client),
                 meta/catalogs/search, streams (find/labels), aiostreams, torrentio (url builder), trakt, tmdb,
                 subtitles, skipintro, library domain, debrid, redact, recordMapping (state <-> records).
src/main/        Electron only: windows, mpv player, safeStorage, dialogs, IPC wiring, desktop sync engine (src/main/sync).
src/renderer/    One React UI for desktop and web. `lib/api.ts` picks window.api (Electron preload) or the HTTP
                 implementation (`lib/webApi.ts`) when not in Electron. Web player page replaces mpv on the web.
src/shared/      Types/contracts (no runtime deps).
server/          Fastify backend: auth, sessions, admin, sync API, RPC for LeApi methods, static site, SSE, migrations,
                 create-admin CLI, Dockerfile. Imports src/core and src/shared.
deploy/          docker-compose.yml, backup script, .env.example, cloudflared ingress snippet (no secrets).
```
Rule: src/core must not import `electron`. Stores/secrets/fetch are injected (the existing services.ts DI pattern).

## Data model (Postgres)
- `users(id uuid pk, username citext unique, display_name, password_hash argon2id, disabled bool, created_at, updated_at)`
- `sessions(id uuid pk, user_id fk, token_hash bytea unique /*sha256 of random 32B*/, client 'web'|'desktop', device_name, created_at, last_seen_at, expires_at, ip, user_agent)`
- `records(user_id fk, collection text, key text, value jsonb, deleted bool, version bigint /*global sequence*/, client_updated_at bigint, updated_at timestamptz, pk(user_id, collection, key))` + index (user_id, version)
- `record_conflicts(id, user_id, collection, key, losing_value jsonb, losing_client_updated_at, created_at)` — kept 30 days
- `applied_ops(user_id, op_id, pk(user_id, op_id), created_at)` — idempotent push, kept 30 days
- `secrets(user_id fk, name text, ciphertext bytea, iv bytea, tag bytea, last4 text, updated_at, pk(user_id, name))` — AES-256-GCM, key from env `SECRETS_KEY` (32 bytes base64) in `/opt/lestreaming/.env` (600)
- `admins(id, username unique, password_hash, totp_secret_encrypted, created_at)`, `admin_sessions(...)` (30 min idle, 8 h max)
- `access_log(id, at, actor_kind 'user'|'admin', username_attempted, ip, action, success)` — kept 90 days
- Migrations: plain numbered SQL files in `server/migrations`, applied at startup in a transaction.

## Sync protocol (desktop and web)
- Records = (collection, key) -> value; see `SYNC_COLLECTIONS` for key formats. Settings are one record per leaf field, so "last write wins per field". Library items are one record each, so additions from two devices merge naturally.
- Push `POST /api/sync/push {ops}`: per op, if `opId` already applied -> `duplicate`. Else compare with the stored record: higher `clientUpdatedAt` wins (tie -> server). Loser goes to `record_conflicts`. Winner gets a new global `version`. Response: per-op result + cursor.
- Pull `GET /api/sync/pull?since=<cursor>&limit=500` -> records with version > cursor (tombstones included).
- Desktop order of operations: persist each record diff to the encrypted outbox first (write-ahead), then write the local jsonStore and push in order. Replay the outbox at startup to recover interrupted local writes. Offline -> phase 'offline', retry with backoff 5 s -> 5 min, at startup, on resume (powerMonitor) and on `online`. After the outbox is empty: pull and apply to the stores (emitting library:changed / addons:changed / settings:changed).
- `recordMapping` (src/core) is the single source of truth for state <-> records for settings, addons, library and search history (`searchHistory` is a settings leaf); used by desktop sync and by the server's per-user stores. Unit-tested round trip.
- Clock skew: `clientUpdatedAt` is the client clock. `// shortcut: client clocks decide LWW; upgrade to hybrid logical clocks if devices with wrong clocks appear.`
- First login with local data: `authFirstLoginChoice('upload-local')` pushes all local records (with their real timestamps) and then pulls; `'use-account'` replaces the local copy with the account's data.
- Logout: refuse if outbox not empty unless `force`; then revoke the session server-side, delete the token and the local copy (stores reset to defaults, outbox cleared).

## Secrets
- Kinds as today (`SecretKey`: debrid keys, TMDB, Trakt tokens, OpenSubtitles, AIOStreams uuid/password, addon manifest URLs that embed keys).
- Server: encrypted at rest; any client gets masked values (`••••1234`) from `GET /api/secrets`. Plain values: `GET /api/secrets/plain` only for `client='desktop'` sessions, consumed by the desktop main process (stored locally with safeStorage). Web never receives plain secrets: the server uses them itself when running LeApi methods.
- Never logged; redaction as today (redact.ts) on server logs too.

## HTTP API (`https://bunker.arsenale.uk/api`)
- `POST /auth/login {username,password,client,deviceName}` -> web: Set-Cookie `__Host-ls_session` (HttpOnly, Secure, SameSite=Strict, Path=/); desktop: `{token}`. Generic error. Rate limit: 10/min per IP, lock user 15 min after 5 failures (in-memory + access_log; `// shortcut: in-memory limiter, single instance`).
- `POST /auth/logout`, `GET /auth/me`
- `GET /sync/pull`, `POST /sync/push`, `GET /secrets`, `PUT /secrets/:name`, `DELETE /secrets/:name`, `GET /secrets/plain` (desktop)
- `POST /rpc/:method {args: unknown[]}` (web sessions): runs the LeApi method server-side for that user with per-user stores (records-backed) and the user's secrets. Allowed list = LE_API_METHODS minus player*, dialogsOpenFile, auth*, sync*, addonsOpenTorrentioConfigurator, addonsProvisionAioStreams/addonsImportKeysFromAioMetadata (path versions), addonsFindAioStreamsExport, secretsListMasked. Web uses the *Json variants.
- `GET /events` (SSE, web): library:changed, addons:changed, settings:changed, auth:changed, streams:partial. Desktop uses 60 s polling instead of SSE (`// shortcut: desktop polls every 60 s instead of maintaining an SSE connection; upgrade to SSE if sub-minute desktop sync is needed`).
- `GET /stream-check?url=` not needed: the browser plays debrid links directly.
- Auth: cookie (web) or `Authorization: Bearer <token>` (desktop). CSRF: SameSite=Strict + `Origin` must equal the site origin for cookie requests + header `X-LeStreaming: 1` on non-GET.
- Headers on every response: CSP (`default-src 'self'; img-src 'self' https: data:; media-src https: blob:; connect-src 'self'; frame-ancestors 'none'`), HSTS (1 year), X-Content-Type-Options, Referrer-Policy no-referrer.

## Admin (`https://admin.arsenale.uk`, same server, Host-based routing)
- Any path on the admin host serves only the admin login until authenticated. Login = username + password + TOTP (required, otplib). Generic errors, 5/min per IP, lock 30 min after 5 failures, every attempt in access_log.
- Separate cookie `__Host-ls_admin` (30 min idle, 8 h max). Admin API under `/admin-api/*` only on the admin host; user sessions are never valid there and vice versa.
- Functions: list/create users (username, display name, temporary password shown once), reset password, disable/enable, delete (typed confirmation), list sessions per user and revoke, view access log.
- `docker compose exec api node dist/cli/create-admin.js <username>` prints password + TOTP secret + otpauth URI + terminal QR once.
- Recommended: Cloudflare Access (Zero Trust, email OTP for the owner only) in front of admin.arsenale.uk — instructions in the server doc.

## Web version specifics
- Same renderer build target `web` (Vite) served by the server as static files. `webApi.ts` implements WindowApi: RPC methods via fetch, events via SSE, auth/sync methods via the HTTP API, player methods open the web player route.
- Web player: HTML5 `<video>` on the debrid URL. Before playing, guess support from the filename/container/codec (MKV, HEVC/x265, AC3/EAC3/DTS/TrueHD -> likely unsupported; also `canPlayType`) and on error show: clear Italian message, "Apri in VLC/mpv" (downloads a .m3u with the URL) and "Copia link". Progress/watched saved through the same library methods.
- Known web limits: no embedded audio track switching, no ASS styling, HEVC/HDR depend on browser/GPU, 4K remux mostly unplayable, no mpv shaders.

## Deploy (`/opt/lestreaming` on homeserver)
- `docker-compose.yml`: `api` (built from repo Dockerfile, `127.0.0.1:4100:4100`, restart unless-stopped, env_file .env), `db` (postgres:16-alpine, volume `pgdata`, internal network only, no ports), `backup` (daily pg_dump at 03:30 into `/opt/lestreaming/backups`, keep 7).
- `.env` (600, never in git): DATABASE_URL, SECRETS_KEY, SESSION_PEPPER, PUBLIC_ORIGIN, ADMIN_ORIGIN. `deploy/.env.example` in git.
- Tunnel: ingress `bunker.arsenale.uk -> http://localhost:4100` and `admin.arsenale.uk -> http://localhost:4100` before the 404 rule, validate, route dns, restart cloudflared (announce first).

## Tests (vitest)
- Server: auth (argon2, lockout, generic errors), sessions (revoke, expiry, cookie flags), secrets encryption round trip and masking, permissions (user A cannot read/modify user B records/secrets/sessions; user session rejected by admin API; admin host isolation), sync (LWW, tombstones, duplicates, conflicts log, pagination), admin API.
- Desktop sync: offline edits then reconnect; app closed with full outbox then reopened; two devices editing the same field and different items; server back after hours (backoff); logout with pending changes.
- recordMapping round trips.
- Server tests use a real Postgres via docker when available, else pg-mem is NOT allowed (behaviour differences): use testcontainers-free approach = a disposable `postgres:16-alpine` started by the test script; on machines without Docker those tests are skipped with a clear message.
