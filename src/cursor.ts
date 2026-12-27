export interface PageCursor {
  timestamp: string;
  rowid: number;
}

const MAX_CURSOR_LENGTH = 256;
const MAX_TIMESTAMP_LENGTH = 64;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const ROWID_RE = /^[1-9]\d*$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function encodeCursor(timestamp: string, rowid: number): string {
  const bytes = encoder.encode(`${timestamp}|${rowid}`);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeCursor(raw: string): PageCursor | null {
  if (typeof raw !== 'string' || !raw || raw.length > MAX_CURSOR_LENGTH || !BASE64URL_RE.test(raw)) {
    return null;
  }
  try {
    const padded = raw.replace(/-/g, '+').replace(/_/g, '/');
    const padding = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padding));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const decoded = decoder.decode(bytes);
    const parts = decoded.split('|');
    if (parts.length !== 2) return null;
    const [timestamp, rowidStr] = parts;
    if (
      !timestamp ||
      timestamp.length > MAX_TIMESTAMP_LENGTH ||
      /[\x00-\x1f\x7f]/.test(timestamp) ||
      !ROWID_RE.test(rowidStr)
    ) {
      return null;
    }
    const rowid = Number(rowidStr);
    if (!Number.isSafeInteger(rowid) || rowid < 1) return null;
    return { timestamp, rowid };
  } catch {
    return null;
  }
}
