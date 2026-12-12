# Phase 1 HTTP shapes

Public host (`PUBLIC_ORIGIN`):

- `POST /api/auth/login` takes `{ username, password, client, deviceName? }`; returns `{ user, accountIsEmpty }` plus `token` for desktop only. Desktop sends that token as `Authorization: Bearer …`; web gets an HttpOnly cookie. `GET /api/auth/me` returns `{ user }`; `POST /api/auth/logout` returns 204.
- `PUT /api/secrets/:name` takes `{ value: string }`; `PUT` and `DELETE` return 204. `GET /api/secrets` returns `SecretMasked[]`; `GET /api/secrets/plain` returns a `{ [name]: value }` object for desktop sessions only. URI-encode names in paths.
- Push/pull use `src/shared/sync.ts`. Push accepts up to 16 MiB per HTTP request; split larger batches. Retries must keep each op's ID and target together. `sync:changed` carries `{ cursor }` as a notification: pull starting from the last cursor the client actually applied, not the event cursor.
- `GET /api/events` is SSE for web sessions. `POST /api/rpc/:method` returns 501 pending Phase 2.

Admin host (`ADMIN_ORIGIN`): all paths below use `/admin-api`.

| Method and path | Request or result |
| --- | --- |
| `POST /login` | `{ username, password, totp }`; 204 and the admin cookie |
| `GET /me`, `POST /logout` | `{ username }`, 204 respectively |
| `GET /users`, `GET /users/:id` | Array, or `{ user }` respectively |
| `POST /users` | `{ username, password, displayName? }`; password 6–256 characters, blank or omitted displayName defaults to username; 201 with `{ user }` |
| `PATCH /users/:id` | `{ username?, displayName? }`; `{ user }` |
| `POST /users/:id/reset-password` | `{ temporaryPassword }`; revokes user sessions |
| `POST /users/:id/disable`, `POST /users/:id/enable` | 204; disabling also revokes user sessions |
| `DELETE /users/:id` | `{ confirm: username }`; 204 |
| `GET /users/:id/sessions`, `DELETE /users/:id/sessions/:sessionId` | Array of active session metadata, or 204 |
| `GET /access-log?limit=100` | Most recent entries first; `limit` is capped at 500 |

Usernames are case-insensitive ASCII letters, digits, `.`, `_` or `-` (1–64 characters). Browser mutations with cookies and admin login require the exact matching `Origin` and `X-LeStreaming: 1`.
