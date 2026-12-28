import type { Locale } from "./i18n";

export function senderName(sender: string, fallback = "Unknown sender") {
  const name = sender
    .match(/^(.+?)\s*</)?.[1]
    ?.replace(/^"|"$/g, "")
    .trim();
  return name || sender.split("@")[0] || fallback;
}

export function senderAddress(sender: string) {
  return sender.match(/<([^>]+)>/)?.[1] || sender;
}

export function senderColor(sender: string) {
  return ["sage", "lavender", "sand", "rose", "blue"][
    Array.from(sender).reduce((sum, char) => sum + char.charCodeAt(0), 0) % 5
  ];
}

function intlLocale(locale: Locale) {
  return locale === "zh" ? "zh-CN" : "en-US";
}

interface DateFormatters {
  shortTime: Intl.DateTimeFormat;
  shortDay: Intl.DateTimeFormat;
  full: Intl.DateTimeFormat;
  groupDay: Intl.DateTimeFormat;
}

const dateFormattersCache: Partial<Record<Locale, DateFormatters>> = {};

function getDateFormatters(locale: Locale): DateFormatters {
  let formatters = dateFormattersCache[locale];
  if (!formatters) {
    const tag = intlLocale(locale);
    formatters = {
      shortTime: new Intl.DateTimeFormat(tag, {
        hour: "numeric",
        minute: "2-digit",
      }),
      shortDay: new Intl.DateTimeFormat(tag, {
        month: "short",
        day: "numeric",
      }),
      full: new Intl.DateTimeFormat(tag, {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }),
      groupDay: new Intl.DateTimeFormat(tag, {
        month: "long",
        day: "numeric",
      }),
    };
    dateFormattersCache[locale] = formatters;
  }
  return formatters;
}

export interface FormattedRowDate {
  dateKey: string;
  short: string;
  full: string;
  groupLabel: string;
}

export function formatParsedDate(
  date: Date,
  locale: Locale,
  todayKey: string,
  fallback = "Unknown date",
  todayLabel?: string,
): FormattedRowDate {
  const dateKey = date.toDateString();
  if (Number.isNaN(date.getTime())) {
    return {
      dateKey,
      short: fallback,
      full: fallback,
      groupLabel: todayLabel ?? "",
    };
  }
  const formatters = getDateFormatters(locale);
  const isToday = dateKey === todayKey;
  return {
    dateKey,
    short: isToday
      ? formatters.shortTime.format(date)
      : formatters.shortDay.format(date),
    full: formatters.full.format(date),
    groupLabel:
      todayLabel === undefined
        ? ""
        : isToday
          ? todayLabel
          : formatters.groupDay.format(date),
  };
}

export function shortDate(
  value: string,
  locale: Locale = "en",
  fallback = "Unknown date",
) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  const formatters = getDateFormatters(locale);
  return date.toDateString() === new Date().toDateString()
    ? formatters.shortTime.format(date)
    : formatters.shortDay.format(date);
}

export function fullDate(
  value: string,
  locale: Locale = "en",
  fallback = "Unknown date",
) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? fallback
    : getDateFormatters(locale).full.format(date);
}

export function dateGroupLabel(
  value: string,
  locale: Locale,
  todayLabel: string,
) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return todayLabel;
  if (date.toDateString() === new Date().toDateString()) return todayLabel;
  return getDateFormatters(locale).groupDay.format(date);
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

const BARE_EMAIL_RE =
  /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/;
const LOCAL_PART_RE = /^[a-z0-9][a-z0-9._+-]{0,63}$/i;
const DOMAIN_RE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function isValidBareEmail(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.length <= 254 &&
    !hasControlChar(trimmed) &&
    BARE_EMAIL_RE.test(trimmed)
  );
}

export function isValidLocalPart(value: string): boolean {
  return LOCAL_PART_RE.test(value.trim());
}

export function splitEmail(address: string): { local: string; domain: string } {
  const trimmed = address.trim().toLowerCase();
  const at = trimmed.lastIndexOf("@");
  if (at <= 0) return { local: trimmed, domain: "" };
  return { local: trimmed.slice(0, at), domain: trimmed.slice(at + 1) };
}

export function normalizeDomain(value: string): string {
  const cleaned = value.trim().toLowerCase().replace(/^@+/, "");
  return DOMAIN_RE.test(cleaned) ? cleaned : "";
}

const ALIAS_WORDS = [
  "atlas",
  "birch",
  "cedar",
  "cobalt",
  "delta",
  "ember",
  "flint",
  "grove",
  "hazel",
  "linen",
  "maple",
  "north",
  "olive",
  "prism",
  "quartz",
  "river",
  "slate",
  "stone",
  "vapor",
  "wren",
];

export function generateRandomLocalPart(): string {
  const bytes = new Uint32Array(2);
  crypto.getRandomValues(bytes);
  const word = ALIAS_WORDS[bytes[0] % ALIAS_WORDS.length];
  const digits = String(100 + (bytes[1] % 900));
  return `${word}-${digits}`;
}

export function senderMatchesConfig(senders: string[], address: string): boolean {
  const lower = address.trim().toLowerCase();
  return senders.some((pattern) =>
    pattern.startsWith("*@")
      ? lower.endsWith(pattern.slice(1).toLowerCase())
      : pattern.toLowerCase() === lower,
  );
}

// Email documents remain isolated, with active content and external resources blocked.
export function emailDocument(html: string, dark: boolean) {
  const darkStyles = dark
    ? "html{color-scheme:dark}body{background:#18212f!important;color:#dce5f3!important}body *:not(a):not(img):not(svg):not(path){color:inherit!important;background-color:transparent!important;background-image:none!important;border-color:#2c3b52!important}a{color:#8cb8ff!important}"
    : "";
  const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><style>html{color-scheme:light;overflow-wrap:anywhere}body{margin:0;padding:20px;box-sizing:border-box;font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.65;color:#1f2937;background:#ffffff}img,svg,video{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#1d4ed8}${darkStyles}</style>`;
  return `<!doctype html><html><head>${policy}</head><body>${html}</body></html>`;
}
