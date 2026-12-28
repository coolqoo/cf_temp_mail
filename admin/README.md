# Temp Mail admin

A three-pane mailbox workspace and full-page administration console built with React, TypeScript, and Vite.

## Run locally

```sh
npm ci
npm run dev -- --host 0.0.0.0
```

Open the URL printed by Vite and connect with your Worker API address and API secret.

## Build and check

```sh
npm run build
npm run lint
npm run preview
```

Publish `dist/` to your static host, such as Cloudflare Pages. No frontend environment variables are required; the connection is configured in the UI.

## Workspace structure

- **Mail (`#mail`)**: Three-pane layout on desktop (left mailbox rail, middle message list, right reading and inline compose pane). Below 960px, the mailbox rail becomes a slide-over drawer. Below 768px, the list and reader/composer show full-width with browser Back support.
- **Named mailboxes**: Add custom mailbox names (short aliases using the detected/default catch-all domain or full addresses) from the left rail or Admin console. Selecting a mailbox filters the inbox by exact recipient address (`GET /api/emails?to_address=...`) and provides Inbox, Unread, and Sent (`GET /api/sent?from=...`) tabs. Pinned mailboxes are stored per Worker URL in browser `localStorage` and preserved across disconnects.
- **Inline compose and reply**: Writing a new message or replying opens directly in the right pane without modal dialogs. Sent history is a first-class Mail view with delivery status, submission/provider/RFC identifiers, and sandboxed body rendering.
- **Admin (`#admin/outbound`, `#admin/mailboxes`, `#admin/connection`)**: Dedicated full-page console for outbound providers and sender routes (stored encrypted in D1 via `/api/mail/settings`), saved mailboxes and default catch-all domain, server connection details, theme preference, auto-refresh, and inline disconnect confirmation.

## Appearance, language, and security

The interface supports Chinese and English, defaulting to the browser/system language with a compact icon-only switcher in the top-right corner (`文A` + sun/moon) and a full preference row in **Admin → Connection**. Light and dark themes follow system preference until changed, persist in `localStorage`, and apply before initial paint. HTML email content is rendered inside a strict sandboxed iframe with scripts, forms, same-origin access, and external resource loading blocked. Verification links accept HTTP(S) URLs only.
