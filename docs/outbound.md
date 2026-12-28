# Outbound mail

Sending is off by default. The inbox continues to use Cloudflare Email Routing. Outbound providers, sender routes, and rate limits are stored in D1 and managed visually from **Admin → Connection settings → Outbound mail settings** (or the gear icon next to Sent / Compose once enabled). All transports share `POST /api/send`.

Legacy environment variables (`MAIL_PROVIDER`, `MAIL_CONFIG`, `MAIL_FROM`, `MAIL_FROM_DOMAIN`, `SMTP_*`, `RESEND_API_KEY`, `MAIL_TOKEN`, `MAIL_RATE_LIMIT`) are no longer read.

## Upgrade

1. Use [init.sql](../schema/init.sql) **only for a fresh database**. On schema 003, apply [004](../schema/migration_004_outbound.sql), [005](../schema/migration_005_mail_threads.sql), [006](../schema/migration_006_mail_settings.sql), and [007](../schema/migration_007_sent_metadata.sql), each **once**. Skip any migration already applied; do not rerun ALTER TABLE statements. If 006 is already present, apply only 007. Substitute `--local` when testing on a local database. No mailboxes or addresses need to be re-created.

   ```sh
   npx wrangler d1 execute temp_mail --remote --file=./schema/migration_004_outbound.sql
   npx wrangler d1 execute temp_mail --remote --file=./schema/migration_005_mail_threads.sql
   npx wrangler d1 execute temp_mail --remote --file=./schema/migration_006_mail_settings.sql
   npx wrangler d1 execute temp_mail --remote --file=./schema/migration_007_sent_metadata.sql
   ```

2. Set a cryptographically random master encryption key (at least 16 characters; generate 32 random bytes, e.g. with `openssl rand -hex 32`) so provider credentials can be encrypted with AES-256-GCM before being saved to D1:

   ```sh
   npx wrangler secret put CONFIG_ENCRYPTION_KEY
   ```

   Keep this key separate from `API_SECRET` so rotating `API_SECRET` does not invalidate saved provider credentials. If you rotate `CONFIG_ENCRYPTION_KEY`, sending fails closed until you re-enter provider secrets in the Admin UI. The global stop switch remains available if credentials or the EMAIL binding become unavailable.

3. Optionally run `npx wrangler secret put SEND_SECRET`. When present, this is the only credential accepted by `POST /api/send`. The dashboard prompts for it on each submission. Without it, **all holders of `API_SECRET` can send**. Inbox, sent history, and **outbound mail settings** always require `API_SECRET`. Treat that key as an administrator credential; any client holding it can now change outbound configuration. Do not share it with an untrusted client.
4. To use Cloudflare Email Sending, add the top-level binding to `wrangler.toml`:

   ```toml
   [[send_email]]
   name = "EMAIL"
   ```

5. Deploy the Worker with `npm run deploy` and rebuild and publish the [admin app](../admin/README.md).
6. Open the admin dashboard, click **Settings → Outbound mail settings**, add one or more providers and sender routes, toggle **Enable outbound mail**, and save.

To disable sending, toggle **Enable outbound mail** off in the admin dashboard and save. Existing sent records stay in D1 and remain readable.

## Providers and security

Credentials are encrypted in D1 (`enc:v1:...` using HKDF-SHA256 + AES-256-GCM with `CONFIG_ENCRYPTION_KEY`) and are never returned to the browser. `GET /api/mail/settings` reports only whether a saved credential is available. Leaving the secret input blank for the same provider name and type preserves its saved credential, including when changing its destination; changing the name or type requires a new credential. Change destinations only to trusted services.

### Resend

Choose type **Resend** and enter your `RESEND_API_KEY`. [Verify the sending domain](https://resend.com/docs/guides/dns/cloudflare) and keep Cloudflare's incoming MX records. Leave Resend inbound routing off for the same domain. [Resend supports aliases on verified domains](https://resend.com/docs/knowledge-base/how-do-I-create-an-email-address-or-sender-in-resend).

### SMTP

Choose type **SMTP** and enter:
- **SMTP host**: a public DNS hostname (IP literals, `localhost`, `.local`, `.internal`, and metadata hosts are rejected).
- **Port**: `465` (default `tls`) or `587` (default `starttls`). Port `25` is excluded due to [Workers TCP restrictions](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/).
- **Security**: `tls` for implicit TLS or `starttls` for mandatory TLS upgrade. The adapter supports AUTH PLAIN and LOGIN over TLS and aborts before authentication if the upgrade fails.
- **Username & SMTP password**: account login or app password.

### Cloudflare Email Sending

Requires the `[[send_email]] name = "EMAIL"` Worker binding. Onboard a [sending domain](https://developers.cloudflare.com/email-service/get-started/send-emails/) for transactional mail. [Recipient limits](https://developers.cloudflare.com/email-service/platform/limits/) depend on your Workers plan. Free accounts can only send to verified destinations.

### Custom HTTPS gateway

Choose type **Custom HTTPS**, enter a public `https://` endpoint (no embedded credentials, no `localhost`/private/link-local/CGNAT IPs), and provide the Bearer token. The Worker sends an HTTPS JSON POST with `Authorization: Bearer <token>` and `Idempotency-Key: <local message UUID>`. The gateway receives bare `from`, optional `fromName`, recipients, subject, and message contents. The Worker converts reply fields into an optional `headers` object (`In-Reply-To`, `References`), not arbitrary headers chosen by the caller.

After accepting the message, return a 2xx JSON response such as `{"id":"gateway-123","status":"accepted","messageId":"<actual-id@example.com>"}`. The existing `id` remains the opaque provider ID; the optional `messageId` must be the actual RFC Message-ID of the submitted email, not a tracking UUID. Use the same result for repeat requests with the same key. Redirects are not followed.

## Sender routes

Routes match case-insensitively. An exact address (e.g. `admin@example.com`) takes precedence over a wildcard domain (`*@example.com`) regardless of order. Subdomains need separate entries (e.g. `*@vip.example.com`). Unmatched senders are rejected with `403`.

## Settings API

Protected by `API_SECRET` (never `SEND_SECRET`):

| Endpoint | Result |
| --- | --- |
| `GET /api/mail/settings` | Current `enabled`, `rateLimit`, sanitized `providers` (with `hasSecret`), `routes`, `updatedAt`, and `capabilities` (`encryptionConfigured`, `cloudflareBinding`, `separateSecret`). |
| `PUT /api/mail/settings` | Validates and atomically replaces outbound mail settings in D1 if the supplied `updatedAt` matches the last view (or `null` for initial setup). A stale revision returns `409`; reload before editing again. Omit `secret` (or pass `""`) only for the same provider name and type. Returns the updated sanitized view. |

Example `PUT /api/mail/settings` payload:

```json
{
  "updatedAt": null,
  "enabled": true,
  "rateLimit": 10,
  "providers": {
    "aliases": { "type": "resend", "secret": "re_..." },
    "office": {
      "type": "smtp",
      "host": "smtp.example.com",
      "port": 587,
      "security": "starttls",
      "username": "admin@example.com",
      "secret": "app-password"
    }
  },
  "routes": {
    "*@example.com": "aliases",
    "admin@example.com": "office"
  }
}
```

## Outbound API

Use `Authorization: Bearer <secret>` or `x-api-key: <secret>` (`SEND_SECRET` if configured, otherwise `API_SECRET`).

```http
POST /api/send
Content-Type: application/json
Authorization: Bearer <sending-secret>
Idempotency-Key: order-123-reply-1

{
  "from": "shop@example.com",
  "fromName": "Example Support",
  "to": ["buyer@example.org"],
  "subject": "Your order",
  "text": "Thanks for your order.",
  "html": "<p>Thanks for your order.</p>"
}
```

Use bare ASCII email addresses, 1–10 recipients, a single-line subject up to 255 characters and at least one of `text` or `html`. The entire JSON request is limited to 256 KiB. Optional `fromName` is the display name (single line, no control characters, up to 128 characters). It is used only for presentation; sender authorization, provider routing, and SMTP envelope use the bare `from` address. Optional `replyTo` sets the address where the recipient should reply.

To reply to a received message, pass its local `replyToId`; the Worker reads the thread headers from D1. To continue an external thread (including a message you sent earlier), instead pass `inReplyTo` (one RFC Message-ID, e.g. `<previous@example.com>`) and/or `references` (an array of such IDs). **Do not combine the two modes.** Attachments, CC, BCC, provider overrides, and arbitrary headers are unsupported and rejected.

- `202` means the provider accepted submission, **not** final delivery. The response and `GET /api/sent/:id` distinguish three identifiers: `id` (local D1 submission UUID), `providerId` (provider's receipt or adapter identifier), and `messageId` (RFC Message-ID when known). Only the RFC ID belongs in a subsequent `inReplyTo`.
- SMTP returns the Message-ID used in the submitted MIME. Resend normally returns an opaque ID only (`messageId` is null). A custom gateway may return an RFC `messageId`; the Cloudflare binding depends on what its acknowledgement provides.
- `400`, `413`, or `415` indicates invalid input. `401` is an invalid secret, `403` a disabled or unauthorized sender, `404` a missing original message, and `503` missing migration/encryption key or invalid stored settings.
- `429` means the rolling 60-second limit (`rateLimit`, default `10`, max `10000`) has been reached. Failed attempts count.
- `502` with `failed` indicates a rejection or pre-submission failure. With `unknown`, check the upstream provider before resending. There is no automatic retry or fallback.

Supply a unique `Idempotency-Key` (1–128 printable non-space ASCII characters) for each logical submission. Reuse it on network retries with the same content. The key remains reserved for the lifetime of its D1 record. An authenticated replay of the same message returns the original outcome even if the inbox original has been removed or sender settings have changed or been disabled. It never submits another email. A different payload, a submission in progress, or a configuration change before reservation returns `409`; new sends still require an enabled, authorized sender. A configuration change cannot recall a submission that has already been reserved. Interrupted attempts still pending after two minutes display as `unknown`.

| Endpoint | Result |
| --- | --- |
| `GET /api/mail/config` | Allowed sender patterns and whether a separate secret is required. Empty senders indicate sending is disabled. |
| `GET /api/sent?cursor=…&from=shop%40example.com` | Newest attempts first, 20 per page, with `hasMore` and `nextCursor`. Optional `from` filters on the bare sender address, case-insensitively. Legacy `?page=N` remains supported without `cursor`. |
| `GET /api/sent/:id` | Submission status, time, provider/RFC identifiers and stored message contents. |

### Troubleshooting a failed submission

Use the returned local `id` to correlate a failed or unconfirmed attempt with the Worker log (for example, `wrangler tail`). Only a bounded reason and available status code are logged, not SMTP commands, authentication material, upstream response bodies, recipient addresses, or message contents. Never automatically replay an unconfirmed send with a new key.
