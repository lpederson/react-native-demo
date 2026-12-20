# Shoplist sync on Cloudflare

The server for the app's shared lists: sign-in by email or phone, accounts,
and the lists themselves, live over a WebSocket. It runs the same reducer as
the app (`../src/grocery/core/`).

- `src/index.ts`: the Worker. Every request comes through here, and it is
  the only way in to the Durable Objects.
- `AuthDirectory` (`src/directory.ts`): users, contact addresses, sessions,
  sign-in codes and rate limits, in its own SQLite database.
- `ListsServer` (`src/lists.ts`): every list, and the WebSocket connections.
  Each connection belongs to a signed-in user, who sees only the lists they
  are a member of; every change is checked against `core/authorize.ts`.

## Routes

| Route | |
| --- | --- |
| `POST /auth/start` `{contact}` | Sends a six-digit code to an email address or an E.164 phone number (`+15551234567`). |
| `POST /auth/verify` `{contact, code}` | Returns `{token, user, contactHint, isNewUser}`. Creates the account the first time. |
| `POST /auth/sign-out` | Ends this session, and closes its connections. |
| `GET /me`, `PATCH /me` `{name}` | The signed-in user; renaming also updates their name on every list. |
| `DELETE /me` | Deletes the account: the person leaves every list and their name is replaced with "Former member" everywhere (history included); lists they owned go to the next member, or are deleted if nobody else is on them. Their sessions, contacts and codes are deleted. |
| `POST /lists/:id/link` | Any member makes the list's invite link (replacing the last), valid for 14 days. Returns `{url, expiresAt}`. |
| `POST /join` `{code}` | Joins the list of an invite link. Returns `{listId, name}`; 404 if the link expired or was replaced. |
| `GET /join/:code` | The page an invite link opens: a button that opens the app (`shoplist://join/:code`). It shows nothing about the list. |
| `POST /lists/:id/invites` `{contact}` | Any member invites an address. Someone who already has an account joins at once; anyone else joins when they first sign in with it. |
| `GET /sync` | The WebSocket. |
| `GET /admin/export`, `PUT /admin/import`, `POST /admin/claim` `{contact}` | Backups, restores, and giving lists from before sign-in an owner. Need `ADMIN_TOKEN`. |

All but `/auth/start`, `/auth/verify`, `GET /join/:code` and the admin routes need `Authorization: Bearer <session token>`.

## Personal data

- Email addresses and phone numbers are stored only as keyed hashes
  (HMAC-SHA256 with `PII_PEPPER`), so the server can look up an account but
  not list the addresses. Only a masked form ("l•••@gmail.com", "•••• 4567")
  is kept for display.
- Names, the masked addresses, and the lists (with their items and history)
  are encrypted with AES-256-GCM using `DATA_KEY`. User ids are random.
- Invite link codes are stored only as keyed hashes, and phones never get
  them back: the link is shown only on the phone that made it.
- Session tokens and sign-in codes are stored as hashes. Sessions last 90
  days; codes last 10 minutes.
- An address can be sent 5 codes, and get 5 wrong, per hour.
- Email codes go through Resend; SMS goes through Twilio Verify, which sends
  and checks its own codes, so Twilio sees phone numbers but not names.
- Codes and addresses are never logged, except by dev mode (below).

**Never change `PII_PEPPER` or `DATA_KEY` once there is data**: nobody could
sign in to their account, and the lists could not be read. Keep a copy
somewhere safe, such as a password manager.

## Deploy

One-time setup:

1. `npx wrangler login`
2. Email: in [Resend](https://resend.com), verify a domain you own and create
   an API key. Set `EMAIL_FROM` in `wrangler.jsonc` to an address on that
   domain, such as `"Shoplist <signin@yourdomain.com>"`.
3. SMS: in the [Twilio console](https://console.twilio.com), create a Verify
   service. You need the account SID, an auth token and the service SID
   (`VA…`).
4. Set the secrets. Each command asks for the value:

   ```sh
   npx wrangler secret put PII_PEPPER          # openssl rand -hex 32
   npx wrangler secret put DATA_KEY            # openssl rand -base64 32
   npx wrangler secret put ADMIN_TOKEN         # openssl rand -hex 24
   npx wrangler secret put RESEND_API_KEY
   npx wrangler secret put TWILIO_ACCOUNT_SID
   npx wrangler secret put TWILIO_AUTH_TOKEN
   npx wrangler secret put TWILIO_VERIFY_SERVICE_SID
   npx wrangler secret delete SYNC_TOKEN       # from before sign-in, if set
   ```

Then deploy, with `npm run deploy`.

Phone sign-in is **off** for now (`PHONE_SIGN_IN` is `"false"` in
`wrangler.jsonc`): phone numbers are refused for sign-in and invites, and the
app asks for an email address only. To turn it on once the Twilio secrets
are set, make it `"true"` here and set `PHONE_SIGN_IN = true` in the app's
`src/grocery/config.ts`, then deploy and ship a new app build.

Without the Resend secrets, email sign-in says "Email sign-in is not set up
on the server"; with phones on but no Twilio secrets, "Phone sign-in…".

### Lists from before sign-in

Lists created before sign-in have no owner, so nobody sees them. To give
them to your account, sign in once in the app, then run:

```sh
curl -X POST https://lists-sync.pedersonlukeb.workers.dev/admin/claim \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"contact":"you@example.com"}'
```

You own them from then on. Share them from each list's **Share** screen.

### Backups

```sh
curl https://lists-sync.pedersonlukeb.workers.dev/admin/export \
  -H "Authorization: Bearer <ADMIN_TOKEN>" > backup.json
```

The backup is not encrypted, so keep it somewhere private. To restore one
(it replaces all lists), send it to `PUT /admin/import` with
`--data-binary @backup.json`. The Node server's old data in
`../server/data/grocery.json` can be imported the same way, then claimed.

## Develop

```sh
cp .dev.vars.example .dev.vars   # then fill in the two random values
npm run dev                      # http://localhost:8787, what the app's "Local" server uses
npm test                         # runs the Worker in the local Cloudflare runtime
npm run typecheck
```

With `AUTH_DEV_MODE=true`, no email or SMS is sent: the code is printed in
the terminal and shown in the app. Dev mode only works for requests to
`localhost`, `127.0.0.1` or `10.0.2.2` (the Android emulator), so a deployed
Worker ignores it even if it is set by mistake. Local data is in
`.wrangler/state/` and starts empty; it is separate from the live data.

## Notes

- One `ListsServer` holds every list. That keeps sharing and per-user views
  simple, and it is far within its limits for a household or a group of
  friends. If it outgrows that, split it into one Durable Object per list.
- Phones stay connected while the Durable Objects hibernate; idle time is
  not billed.
- There is no way yet for a user to delete their account.
