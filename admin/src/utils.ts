export function senderName(sender: string) {
  const name = sender
    .match(/^(.+?)\s*</)?.[1]
    ?.replace(/^"|"$/g, "")
    .trim();
  return name || sender.split("@")[0] || "Unknown sender";
}
export function senderAddress(sender: string) {
  return sender.match(/<([^>]+)>/)?.[1] || sender;
}
export function senderColor(sender: string) {
  return ["sage", "lavender", "sand", "rose", "blue"][
    Array.from(sender).reduce((sum, char) => sum + char.charCodeAt(0), 0) % 5
  ];
}
export function shortDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString([], { month: "short", day: "numeric" });
}
export function fullDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown date"
    : date.toLocaleString([], {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}
export function endpointHost(value: string) {
  try {
    return new URL(value).host;
  } catch {
    return value;
  }
}
export function safeLink(value?: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}
