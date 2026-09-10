# Temp Mail admin UI/UX

The admin is a private, receive-only mailbox backed by the existing Worker API. Its production interface has a two-pane desktop layout and a separate inbox/reader flow on phones.

## Main workspace

The top bar contains the product identity, connection settings, and a Night theme switch. The message list and reader fill the workspace without a navigation sidebar. No demonstration data or alternate API implementation is included.

The recipient filter is always visible above the list. It queries `to_address` by exact match across the complete inbox. All mail and Unread tabs can be combined with this filter. There is no page-level text search. Pagination uses 20 messages per page.

## Message status

Displaying a successfully loaded message marks it read automatically. Messages are not selected automatically when a list, filter, or page loads. Requests for content that never becomes visible do not trigger read updates.

The reader includes a Read / Unread switch. Manually setting a message unread is retained while that message remains open, including during refresh. Opening it again marks it read.

In the Unread view, a newly read message leaves the list while its reader stays open. Other messages are not opened automatically. Failed status requests leave the existing status intact and expose an error.

## Reader and actions

The reader includes subject, sender, recipient, received time, status, previous/next controls, and deletion with confirmation. It supports HTML and plain text, code copying, recipient/sender copying, and message ID copying. Verification links accept only HTTP(S).

HTML is sandboxed, and automatic remote resources and scripts are blocked. Text wraps without overflowing the page. Deletion failures remain visible inside the confirmation dialog.

## Appearance and responsive behavior

Use cool slate and blue for both light and night themes. Save manual theme selection in browser storage and apply it before first paint. Default to the operating system theme. Include login, dialogs, email content, loading states, and errors in both themes.

At widths of 900px and above, show the list and reader together. Below 900px, start with the list; tapping a message opens the reader. Back navigation preserves filters and list scroll. Keep reader actions and the theme control available on phones. Use touch-friendly controls and wrap long content within the reader.

## Connection and feedback

Require a real API address and secret. Validate the connection before entering the workspace. Retain the existing local-storage authentication model; disconnect removes credentials.

Keep controls accessible with visible focus, native buttons, switch semantics, format-tab keyboard navigation, and focus-contained dialogs. Support reduced motion. Show loading, empty, and retryable errors in their relevant panels. Optional auto-refresh runs every 30 seconds while the page is visible.
