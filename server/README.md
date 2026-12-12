# Phase 1 HTTP shapes

Public host (`PUBLIC_ORIGIN`):

- `POST /api/auth/login` takes `{ username, password, client: 'desktop', deviceName? }`; returns `{ user, accountIsEmpty, token }`. Desktop sends the token in the `Authorization: Bearer` header (no website, no web cookie sessions). `GET /api/auth/me` returns `{ user }` (`avatarVersion: 0` whenever no avatar is stored); `POST /api/auth/logout` returns 204.
- `POST /api/auth/password` takes `{ currentPassword, newPassword }` (6–256 chars); returns 204 and revokes all other sessions of the same user. Lockout is per user after 5 wrong attempts (plus IP rate limit).
- `PUT /api/account/avatar` accepts raw `image/jpeg`, `image/png`, or `image/webp` bytes (max 5 MiB, scoped parser, magic-byte checked, cropped/resized to 256×256 WebP without EXIF); returns `{ avatarVersion }`. `GET /api/account/avatar` returns the caller's WebP bytes (`cache-control: private, no-cache`) or 404. `DELETE /api/account/avatar` clears the avatar and returns 204.
- `PUT /api/secrets/:name` takes `{ value: string }`; `PUT` and `DELETE` return 204. `GET /api/secrets` returns `SecretMasked[]`; `GET /api/secrets/plain` returns a `{ [name]: value }` object for desktop sessions only. URI-encode names in paths.
- Push/pull use `src/shared/sync.ts`. Push accepts up to 4 MiB per HTTP request; split larger batches. Retries must keep each op's ID and target together.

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

Usernames are case-insensitive ASCII letters, digits, `.`, `_` or `-` (1–64 characters). Admin cookie mutations and admin login require the exact matching `Origin` and `X-LeStreaming: 1`.
