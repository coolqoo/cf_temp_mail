# Temp Mail admin

A production mailbox workspace built with React, TypeScript, and Vite.

## Run locally

```sh
npm ci
npm run dev -- --host 0.0.0.0
```

Open the URL printed by Vite and connect with your Worker API address and API secret. To use a phone on the same Wi-Fi, open the printed Network URL.

## Build and check

```sh
npm run build
npm run lint
npm run preview
```

Publish `dist/` to your static host, such as Cloudflare Pages. No frontend environment variables are required; the connection is configured in the UI. The application contains only the real API client.

## Mailbox behavior

- Desktop: a message list and reader, without a separate navigation sidebar.
- Phones and tablets below 900px: inbox first, followed by a full-width reader. The Inbox button and browser Back retain the recipient filter and list scroll position.
- The recipient filter is always visible. It uses the backend’s exact-match `to_address` filter across the full inbox. Combine it with All mail / Unread. There is no page search.
- Messages are marked read only after their content has loaded and the reader is visible. Loading the inbox does not automatically select or mark a message read.
- The Read / Unread switch changes message status. Manually marking the open message unread keeps it unread during refreshes. Opening it again marks it read.
- When a message becomes read in the Unread view, it leaves the list while its reader stays open. The next unread message is never automatically opened.
- Pagination fetches `COUNT(*)` once per filter (or manual page-1 refresh), computes page totals locally, and navigates with keyset cursors (`cursor` + `includeTotal=0`) to keep D1 row reads low. Reading a message in All mail does not reload the list.
- Auto-refresh is optional, refreshes the current filter on page 1 every 30 seconds without requesting a recount, and pauses while the page is hidden.
- HTML and plain text views, verification-code copying, sender/recipient copying, and message ID copying are available in the reader.

## Outbound mail

Open **Connection settings → Outbound mail settings** to configure outbound providers (SMTP, Resend, Custom HTTPS, or Cloudflare EMAIL), sender routes, rate limits, and the global enable switch. Provider credentials are encrypted in D1 with `CONFIG_ENCRYPTION_KEY` on the Worker and are never echoed back to the browser. Leave a saved credential field blank for the same provider name and type to keep it unchanged, including when intentionally changing its destination. Only use trusted destinations. Concurrent edits must be reloaded before saving.

Once enabled, use Compose to write plain text or HTML source. Enter one or more comma-separated recipients. Reply suggests the actual envelope recipient as the sender when allowed, and the incoming Reply-To or From as the destination. Verify both before sending. If the Worker requires a separate send secret, enter it for each submission. The dashboard does not persist it.

Sent opens a paginated log of attempts and message bodies, including when outbound sending has been stopped. Accepted means the upstream service accepted the submission. Check provider logs before resending an unconfirmed message.

## Appearance and accessibility

The interface uses cool slate surfaces and blue accents. The Night switch is available before and after connecting. It follows the device preference until changed, then saves the choice in this browser and restores it before the page renders. Light and dark themes include controls, empty/error states, dialogs, and email content. In night mode, the HTML reader adapts text and background colors for readability.

Controls include visible keyboard focus, keyboard-operable format tabs, reduced-motion support, and modal focus containment.

## Connection and email content

The API secret is stored in this browser’s local storage, matching the existing single-user authentication model. Disconnect removes the saved connection and retains the theme preference. Requests have timeouts; stale list and detail requests are cancelled. Status updates are reconciled with in-flight reads, and failures leave the actual message status visible so the switch can be retried.

Email HTML is sandboxed. Scripts, forms, same-origin access, and automatic external resources are blocked. Email layout is isolated from the admin interface. Verification links accept only HTTP(S) URLs and open separately. Clipboard operations require HTTPS or localhost; unavailable clipboard access shows an inline fallback message.

## Verification

The production interface is tested against a disposable local HTTP fixture API that is separate from the application and its build. Checks cover rapid selection, auto-read timing, manual unread persistence, combined recipient/unread filters, failed status updates, pagination, deletion, theme persistence, browser Back, and light/dark layouts at phone, tablet, and desktop widths. Browser emulation checks do not replace physical-device testing.
