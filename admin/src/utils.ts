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

// Email documents remain isolated, with active content and external resources blocked.
export function emailDocument(html: string, dark: boolean) {
  const darkStyles = dark
    ? "html{color-scheme:dark}body{background:#111b2c!important;color:#d9e2f2!important}body *:not(a):not(img):not(svg):not(path){color:inherit!important;background-color:transparent!important;background-image:none!important;border-color:#34425a!important}a{color:#93b4ff!important}"
    : "";
  const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><style>html{color-scheme:light;overflow-wrap:anywhere}body{margin:0;padding:20px;box-sizing:border-box;font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#334155;background:white}img,svg,video{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#2563eb}${darkStyles}</style>`;
  return `<!doctype html><html><head>${policy}</head><body>${html}</body></html>`;
}
