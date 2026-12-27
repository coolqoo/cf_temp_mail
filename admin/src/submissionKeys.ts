import type { OutgoingMessage } from "./types";

// An edit that is undone is still the same submission. Keep unconfirmed
// keys for this compose dialog's lifetime, even after a different send attempt.
export function reserveSubmission(
  keys: Map<string, string>,
  message: OutgoingMessage,
) {
  const payload = JSON.stringify(message);
  const key =
    keys.get(payload) ??
    Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
  keys.set(payload, key);
  return {
    key,
    clearFailed() {
      if (keys.get(payload) === key) keys.delete(payload);
    },
  };
}
