import type { SavedMailbox } from "./types";
import { isValidBareEmail, normalizeDomain } from "./utils";

const MAILBOX_PREFIX = "tm_mailboxes::";
const DOMAIN_PREFIX = "tm_default_domain::";
const AUTO_REFRESH_KEY = "tm_auto_refresh";

function mailboxKey(apiBaseUrl: string) {
  return `${MAILBOX_PREFIX}${apiBaseUrl.replace(/\/+$/, "")}`;
}

function domainKey(apiBaseUrl: string) {
  return `${DOMAIN_PREFIX}${apiBaseUrl.replace(/\/+$/, "")}`;
}

export function loadMailboxes(apiBaseUrl: string): SavedMailbox[] {
  if (!apiBaseUrl) return [];
  try {
    const raw = localStorage.getItem(mailboxKey(apiBaseUrl));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: SavedMailbox[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const address =
        typeof item.address === "string"
          ? item.address.trim().toLowerCase()
          : "";
      if (!isValidBareEmail(address) || seen.has(address)) continue;
      seen.add(address);
      result.push({
        id:
          typeof item.id === "string" && item.id.trim()
            ? item.id
            : crypto.randomUUID(),
        address,
        label:
          typeof item.label === "string" && item.label.trim()
            ? item.label.trim().slice(0, 64)
            : undefined,
        createdAt:
          typeof item.createdAt === "string" && item.createdAt
            ? item.createdAt
            : new Date().toISOString(),
      });
    }
    return result;
  } catch {
    return [];
  }
}

export function saveMailboxes(apiBaseUrl: string, list: SavedMailbox[]) {
  if (!apiBaseUrl) return;
  try {
    localStorage.setItem(mailboxKey(apiBaseUrl), JSON.stringify(list));
  } catch {
    /* Ignore storage quota or privacy-mode errors. */
  }
}

export function loadDefaultDomain(apiBaseUrl: string): string {
  if (!apiBaseUrl) return "";
  try {
    return normalizeDomain(localStorage.getItem(domainKey(apiBaseUrl)) ?? "");
  } catch {
    return "";
  }
}

export function saveDefaultDomain(apiBaseUrl: string, domain: string) {
  if (!apiBaseUrl) return;
  try {
    const normalized = normalizeDomain(domain);
    if (normalized) localStorage.setItem(domainKey(apiBaseUrl), normalized);
    else localStorage.removeItem(domainKey(apiBaseUrl));
  } catch {
    /* Ignore storage errors. */
  }
}

export function loadAutoRefresh(): boolean {
  try {
    return localStorage.getItem(AUTO_REFRESH_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveAutoRefresh(enabled: boolean) {
  try {
    localStorage.setItem(AUTO_REFRESH_KEY, enabled ? "1" : "0");
  } catch {
    /* Ignore storage errors. */
  }
}
