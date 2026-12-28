# Personal Temp Mail

A full-stack catch-all temporary mailbox system built on Cloudflare's ecosystem: **Email Routing**, **Workers**, **D1 Database**, and **Pages**.

## Features

- **Catch-all Mailbox**: Receive emails for any address under your custom domain.
- **Full-Stack Solution**:
  - **Backend**: Cloudflare Worker for email ingestion and REST API.
  - **Frontend**: Modern React-based Admin Dashboard (Cloudflare Pages).
- **Optional outbound mail**: Compose, reply and view submission history. Route senders to SMTP, Resend, Cloudflare or a custom HTTPS gateway. [Setup and API](docs/outbound.md).
- **Authentication**: A shared secret protects the inbox and dashboard. A separate sending secret is optional.
- **Efficient**: Structured email storage in D1, ignoring attachments to save space.
- **Managed**: Built-in support for listing, reading, marking status, and deleting emails.
- **Responsive Admin**: A split-pane desktop workspace and full-screen mobile reader, with recipient filtering, automatic read status, a read/unread switch, verification-code copying, and persistent light/night themes.
- **Smooth Admin UX**: Opening a message loads the detail pane without reloading the mailbox list, so the sidebar keeps its scroll position while browsing older emails.

## Project Structure

```text
.
├── admin/          # React Frontend (Admin Dashboard)
├── schema/         # Database migrations (D1 SQL)
├── src/            # Backend Worker source (TypeScript)
├── wrangler.toml.example
└── .dev.vars.example
```

## Prerequisites

- Cloudflare account with a domain managed on it.
- Cloudflare Email Routing enabled for the domain.
- Node.js 20+ installed locally.

---

## Installation & Deployment

### 1. Backend (Cloudflare Worker & D1)

#### Install Dependencies
```bash
npm install
```

#### Create Database
```bash
npx wrangler d1 create temp_mail
```
Note the `database_id` returned by the command.

#### Configure Wrangler
Copy the example configuration:
```bash
cp wrangler.toml.example wrangler.toml
```
Open `wrangler.toml` and replace `YOUR_DATABASE_ID` with the ID you just created.

#### Initialize Schema
```bash
# For local development
npx wrangler d1 execute temp_mail --local --file=./schema/init.sql

# For production
npx wrangler d1 execute temp_mail --remote --file=./schema/init.sql
```

#### Set API Secret
```bash
npx wrangler secret put API_SECRET
```
*Choose a strong secret. You will need this to log into the Admin panel.*

#### Deploy Backend
```bash
npm run deploy
```

---

### 2. Frontend (Admin Dashboard)

#### Install Dependencies
```bash
cd admin
npm install
```

#### Configure Environment
Run `npm run dev` in the `admin` directory and open the displayed local URL. Enter your Worker API address and secret on the connection screen. For phone testing on the same Wi-Fi, run `npm run dev -- --host 0.0.0.0` and open the displayed Network URL.

#### Build & Deploy to Cloudflare Pages
```bash
npm run build
```
Publish the generated `admin/dist` directory to Cloudflare Pages. See [the admin guide](admin/README.md) for workspace behavior and verification details.

---

### 3. Cloudflare Email Routing Setup

1. Go to your domain in the Cloudflare Dashboard -> **Email** -> **Email Routing**.
2. Create a **Catch-all address**.
3. Set the action to **Send to Worker** and select your `temp-mail` worker.

---

## Documentation

- [中文说明 (Chinese README)](docs/README_CN.md)
- [API Documentation](README.md#api) (See below)

## API Reference

All requests must include one of the following headers for authentication:
- `Authorization: Bearer <your-secret>`
- `x-api-key: <your-secret>`

For outgoing mail see [POST /api/send, Admin settings and sent history](docs/outbound.md#outbound-api). For an existing database follow the [004 → 005 → 006 → 007 upgrade instructions](docs/outbound.md#upgrade) and configure `CONFIG_ENCRYPTION_KEY` before saving providers in the admin dashboard.

### 1. List Emails
Retrieve a list of received emails with recipient filtering and pagination support.

**Endpoint:** `GET /api/emails`

**Query Parameters:**
| Parameter | Type | Required | Default | Description |
| :--- | :--- | :--- | :--- | :--- |
| `page` | `number` | No | `1` | Legacy offset page number (kept for compatibility; omit when using `cursor`) |
| `cursor` | `string` | No | - | Opaque keyset pagination cursor returned as `nextCursor` (skips `OFFSET` and skips `COUNT(*)` by default) |
| `includeTotal` | `boolean` | No | `true` without `cursor`, `false` with `cursor` | Set `0` to skip `COUNT(*)` on multi-page lists (`total`/`totalPages` return `null`) |
| `pageSize` | `number` | No | `20` | Items per page (max 100) |
| `address` | `string` | No | - | Exact envelope recipient, case-insensitive. Use this for a mailbox, even when the visible To header names a different recipient. |
| `since` | `string` | No | - | Only messages with `receivedAt` strictly later than the supplied timestamp, e.g. `2026-01-01T00:00:00.000Z`. |
| `to_address` | `string` | No | - | Existing exact, case-sensitive filter on the displayed To header (may contain a display name). |
| `unread` | `boolean` | No | `false` | Filter for unread emails only (`1`, `true`, `yes`, or `on`) |

New arrivals are timestamped by the Worker, not the sender's Date header. Older rows keep their original timestamps; do not let a legacy future Date header advance a polling watermark beyond the current time. Filters combine with AND. For incremental polling, fetch every page in the window before advancing `since`; overlap the prior boundary and deduplicate by local `id` so messages with the same timestamp are not dropped.

Both list and detail include `messageId` and `inReplyTo` (RFC header IDs, null if unknown) and `references` (ordered array, empty if unavailable). For legacy data these are best-effort; raw headers not stored at receive time cannot be recovered.

**Response Example:**
```json
{
  "page": 1,
  "pageSize": 20,
  "total": 1,
  "totalPages": 1,
  "items": [
    {
      "id": "a1b2c3d4...",
      "address": "test@yourdomain.com",
      "toAddress": "Recipient Name <test@yourdomain.com>",
      "sender": "Sender <sender@example.com>",
      "messageId": "<m2@example.com>",
      "inReplyTo": "<m1@example.com>",
      "references": ["<m1@example.com>"],
      "subject": "Your Verification Code",
      "receivedAt": "2024-03-31T10:00:00.000Z",
      "isRead": false,
      "verificationCode": "123456",
      "verificationLink": "https://example.com/verify?code=123456"
    }
  ]
}
```

---

### 2. Get Email Detail
Retrieve the full content of a specific email, including the message body.

**Endpoint:** `GET /api/emails/:id`

**Response Example:**
```json
{
  "id": "a1b2c3d4...",
  "address": "test@yourdomain.com",
  "toAddress": "Recipient Name <test@yourdomain.com>",
  "sender": "Sender <sender@example.com>",
  "subject": "Your Verification Code",
  "messageId": "<m2@example.com>",
  "inReplyTo": "<m1@example.com>",
  "references": ["<m1@example.com>"],
  "textBody": "Hello, your code is 123456...",
  "htmlBody": "<html>...</html>",
  "receivedAt": "2024-03-31T10:00:00.000Z",
  "isRead": true,
  "verificationCode": "123456",
  "verificationLink": null
}
```

---

### 3. Update Read Status
Mark an email as read or unread.

**Endpoint:** `PATCH /api/emails/:id/status`

**Request Body:**
```json
{
  "isRead": true
}
```

**Response Example:**
```json
{
  "id": "a1b2c3d4...",
  "isRead": true
}
```

---

### 4. Delete Email
Permanently delete a specific email from the database.

**Endpoint:** `DELETE /api/emails/:id`

**Response:** `204 No Content`

---

**Verification codes and links**

The Worker extracts `verificationCode` and `verificationLink` when it receives a message. Both the list and detail endpoints return the stored values. Changes to extraction rules apply to new mail only.

The code extractor compares the subject, plain text and HTML. It preserves case and leading zeros, joins grouped digits, and returns `null` if no candidate has enough context or the best candidates disagree. The result is a string, even for numeric codes.

## Acknowledgments

特别感谢 [Linux.do](https://linux.do/) 社区的支持与反馈，你们的建议让这个项目变得更好。

Special thanks to the [Linux.do](https://linux.do/) community for your support and feedback.

---

## License

MIT
