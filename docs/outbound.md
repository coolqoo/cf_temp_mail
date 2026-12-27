# Outbound mail

Sending is off by default. The inbox continues to use Cloudflare Email Routing. Enabling outbound mail adds Compose, Reply and Sent in the admin app. All transports share `POST /api/send`.

## Upgrade

1. Use [init.sql](../schema/init.sql) **only for a fresh database**. On schema 003, apply [004](../schema/migration_004_outbound.sql) then [005](../schema/migration_005_mail_threads.sql), each **once**, before enabling or updating sending. If the preview's 004 has already been applied, run **only 005**. Substitute `--local` when testing on a local database. No mailboxes or addresses need to be re-created.

   ```sh
   npx wrangler d1 execute temp_mail --remote --file=./schema/migration_004_outbound.sql
   npx wrangler d1 execute temp_mail --remote --file=./schema/migration_005_mail_threads.sql
   ```

2. Pick one configuration below and add its variables to the existing `[vars]` section of `wrangler.toml`. Set the corresponding credentials with `npx wrangler secret put NAME`, or in `.dev.vars` locally. Never put provider credentials in the admin app, client requests or tracked files.
3. Optionally run `npx wrangler secret put SEND_SECRET`. When present, this is the only credential for sending. The dashboard prompts for it on each submission. Without it, **all holders of `API_SECRET` can send**. Inbox and sent history always require `API_SECRET`.
4. Deploy the Worker with `npm run deploy` and rebuild and publish the [admin app](../admin/README.md). Refresh the dashboard after configuration changes.

To disable sending, remove `MAIL_PROVIDER` and `MAIL_CONFIG` and redeploy. Existing records stay in D1. New inbound messages retain reply metadata after migration. Older messages can be answered but may lack the original Reply-To and threading headers.

## One provider

Choose **one** allowed sender rule with each example. Use `MAIL_FROM` for one fixed address or `MAIL_FROM_DOMAIN` for arbitrary addresses at an exact domain. A catch-all inbox does not grant permission to send. Confirm that the provider authorizes the chosen address or domain.

### Resend

```toml
MAIL_PROVIDER = "resend"
MAIL_FROM_DOMAIN = "example.com"
```

Set `RESEND_API_KEY`. [Verify the sending domain](https://resend.com/docs/guides/dns/cloudflare) and keep Cloudflare's incoming MX records. Leave Resend inbound routing off for the same domain. [Resend supports aliases on verified domains](https://resend.com/docs/knowledge-base/how-do-I-create-an-email-address-or-sender-in-resend).

### SMTP

```toml
MAIL_PROVIDER = "smtp"
MAIL_FROM = "admin@example.com"
SMTP_HOST = "smtp.example.com"
SMTP_PORT = "465"
SMTP_SECURITY = "tls"
SMTP_USERNAME = "admin@example.com"
```

Set `SMTP_PASSWORD` to the account's SMTP password or app password. Use `tls` for implicit TLS (default port 465) or `starttls` for a required upgrade (default mode on port 587). The adapter supports AUTH PLAIN and LOGIN over TLS. It stops before authentication if the upgrade fails. Port 25 is excluded due to [Workers TCP restrictions](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/).

### Cloudflare Email Sending

```toml
MAIL_PROVIDER = "cloudflare"
MAIL_FROM_DOMAIN = "example.com"

# Top-level binding. Put this after all [vars] entries.
[[send_email]]
name = "EMAIL"
```

Onboard a [sending domain](https://developers.cloudflare.com/email-service/get-started/send-emails/) for transactional mail. [Recipient limits](https://developers.cloudflare.com/email-service/platform/limits/) depend on your Workers plan. Free accounts can only send to verified destinations. Manual replies from the dashboard also use this binding.

### Custom HTTPS gateway

```toml
MAIL_PROVIDER = "custom"
MAIL_FROM = "admin@example.com"
MAIL_ENDPOINT = "https://gateway.example.com/send"
```

Set `MAIL_TOKEN`. Only use a trusted gateway, since it receives the recipients and message contents. The Worker sends an HTTPS JSON POST with `Authorization: Bearer <MAIL_TOKEN>` and `Idempotency-Key: <local message UUID>`. The gateway receives bare `from`, optional `fromName`, recipients, subject and message contents. The Worker converts reply fields into an optional `headers` object for the gateway (`In-Reply-To`, `References`), not arbitrary headers chosen by the caller. No credentials from the original request are forwarded.

After accepting the message, return a 2xx JSON response such as `{"id":"gateway-123","status":"accepted","messageId":"<actual-id@example.com>"}`. The existing `id` remains the opaque provider ID; the new optional `messageId` must be the actual RFC Message-ID of the submitted email, not a tracking UUID. Use the same result for repeat requests with the same key. Redirects are not followed. Invalid success responses and timeouts leave the outcome unconfirmed.

## Multiple providers

Use `MAIL_CONFIG` **instead of** the single-provider variables. Provider names are local to this deployment. Each secret field names a Worker Secret. The following example uses `RESEND_API_KEY` and `SMTP_PASSWORD`.

```toml
[vars]
MAIL_CONFIG = '''
{
  "providers": {
    "aliases": { "type": "resend", "apiKeySecret": "RESEND_API_KEY" },
    "office": {
      "type": "smtp",
      "host": "smtp.example.com",
      "port": 587,
      "security": "starttls",
      "username": "admin@example.com",
      "passwordSecret": "SMTP_PASSWORD"
    }
  },
  "routes": {
    "*@example.com": "aliases",
    "admin@example.com": "office"
  }
}
'''
```

Routes match case-insensitively. An exact address takes precedence over `*@domain` regardless of order. Subdomains need separate rules. List individual addresses to create an allowlist. Unmatched senders are rejected. A malformed configuration disables sending. Other provider entries can use `{"type":"cloudflare"}` with the `EMAIL` binding, or `{"type":"custom","endpoint":"https://gateway.example.com/send","tokenSecret":"MAIL_TOKEN"}`.

## API

Use `Authorization: Bearer <secret>` or `x-api-key: <secret>` with the credentials described above.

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

Use bare ASCII email addresses, 1–10 recipients, a single-line subject up to 255 characters and at least one of `text` or `html`. The entire JSON request is limited to 256 KiB. Optional `fromName` is the display name (single line, no control characters, up to 128 characters). It is used only for presentation. The sender authorization, provider routing, and SMTP envelope use the bare `from` address. Optional `replyTo` sets the address where the recipient should reply.

To reply to a received message, pass its local `replyToId`; the Worker reads the thread headers from D1. To continue an external thread (including a message you sent earlier), instead pass `inReplyTo` (one RFC Message-ID, e.g. `<previous@example.com>`) and/or `references` (an array of such IDs). The API validates identifiers and bounds the total header length. **Do not combine the two modes.** Supply `from` and `to` even on replies. Attachments, CC, BCC, provider overrides and arbitrary headers are unsupported and rejected.

- `202` means the provider accepted submission, **not** final delivery. The response and `GET /api/sent/:id` distinguish three identifiers: `id` (local D1 submission UUID), `providerId` (provider's receipt or adapter identifier), and `messageId` (RFC Message-ID when known). Only the RFC ID belongs in a subsequent `inReplyTo`. Example SMTP result: `{"id":"…","status":"accepted","providerId":"<…@example.com>","messageId":"<…@example.com>"}`.
- SMTP returns the Message-ID used in the submitted MIME. Resend normally returns an opaque ID only: `providerId` is populated, `messageId` is null unless an RFC ID is actually available. A custom gateway may return an RFC `messageId` as shown above; the Cloudflare binding depends on what its acknowledgement provides. Do not turn a provider or local UUID into a made-up thread ID. Older records and unsuccessful attempts can have null IDs.
- `400`, `413` or `415` indicates invalid input. `401` is an invalid secret, `403` a disabled or unauthorized sender, `404` a missing original message and `503` invalid settings.
- `429` means the rolling 60-second limit has been reached. `MAIL_RATE_LIMIT` defaults to 10 submission attempts across the deployment. Failed attempts count.
- `502` with `failed` indicates a rejection or pre-submission failure. With `unknown`, check the upstream provider before resending. There is no automatic retry or fallback to another transport.

Supply a unique `Idempotency-Key` (1–128 printable non-space ASCII characters) for each logical submission. Reuse it on network retries with the same content. The key remains reserved for the lifetime of its D1 record. An authenticated replay of the same message returns the original outcome even if the inbox original has been removed or sender settings have changed or been disabled. It never submits another email. A different payload or a submission in progress returns `409`; new sends still require an enabled, authorized sender. Interrupted attempts still pending after two minutes display as `unknown`.

| Endpoint | Result |
| --- | --- |
| `GET /api/mail/config` | Allowed sender patterns and whether a separate secret is required. Empty senders indicate a receive-only deployment. |
| `GET /api/sent?page=1&from=shop%40example.com` | Newest attempts first, 20 per page, with `hasMore`. Optional `from` filters on the bare sender address, case-insensitively. |
| `GET /api/sent/:id` | Submission status, time, provider/RFC identifiers and stored message contents. |

Sent records contain message bodies, recipients and provider identifiers. They persist independently of inbox deletions. Plan D1 retention accordingly. For local verification, `npm test` runs against isolated Miniflare databases with a local email binding and mocked HTTP and TCP transports. No provider accounts are needed.

### Troubleshooting a failed submission

Use the returned local `id` to correlate a failed or unconfirmed attempt with the Worker log (for example, `wrangler tail`). Only a bounded reason and available status code are logged, not SMTP commands, authentication material, upstream response bodies, recipient addresses, or message contents. A provider rejection and a lost acknowledgement are different: never automatically replay an unconfirmed send with a new key.
