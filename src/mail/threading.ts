// Keep the header contract deliberately narrower than a general RFC 5322 parser.
// Only a bounded, single-line msg-id can be copied into another email.
const dotAtom = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*";
const messageIdPattern = new RegExp(`^<${dotAtom}@(?:${dotAtom}|\\[[A-Za-z0-9:.%-]+\\])>$`);
export const maxReferencesLength = 900;
export const maxReferenceCount = 32;

export function isMessageId(value: unknown): value is string {
  // An SMTP id generated here can contain a 36-byte UUID and a 253-byte domain.
  return typeof value === 'string' && value.length <= 320 && messageIdPattern.test(value);
}

// Keep the most recent valid references within a single header line, making
// the immediate parent last even when it already appeared earlier in the chain.
export function withParent(references: readonly string[], parent?: string | null): string[] {
  const kept = new Set<string>();
  let length = 0;
  const ids = parent ? [...references, parent] : references;
  for (let i = ids.length - 1; i >= 0; i--) {
    const id = ids[i];
    if (!isMessageId(id) || kept.has(id)) continue;
    length += id.length + (kept.size ? 1 : 0);
    if (length > maxReferencesLength || kept.size >= maxReferenceCount) break;
    kept.add(id);
  }
  return [...kept].reverse();
}

export function parseReferences(value?: string | null): string[] {
  if (!value) return [];
  // Incoming mail (and legacy database rows) can have arbitrary header text.
  // Truncate at whitespace, not in the middle of a token that could look valid.
  const tail = value.length > 4096 ? value.slice(-4096).replace(/^\S*/, '') : value;
  // Consecutive RFC msg-ids need not have whitespace between them.
  return withParent(tail.split(/\s+|(?<=>)(?=<)/));
}
