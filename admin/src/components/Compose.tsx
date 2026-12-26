import { useRef, useState, type FormEvent } from "react";
import { sendMail } from "../api";
import { useAppContext } from "../context";
import type { Email, MailConfig } from "../types";
import { senderAddress } from "../utils";
import Icon from "./Icon";
import Modal from "./Modal";

export default function Compose({
  config,
  reply,
  onClose,
  onAccepted,
}: {
  config: MailConfig;
  reply?: Email;
  onClose: () => void;
  onAccepted: () => void;
}) {
  const { apiBaseUrl, apiSecret, emails } = useAppContext();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [html, setHtml] = useState(false);
  const requestKey = useRef("");
  const { senders, separateSecret } = config;
  const fixed = senders.filter((value) => !value.startsWith("*@"));
  const domains = senders.filter((value) => value.startsWith("*@"));
  const allowed = (from: string) =>
    senders.includes(from.toLowerCase()) ||
    domains.some((pattern) => from.toLowerCase().endsWith(pattern.slice(1)));
  const choices = [
    ...new Set([
      ...fixed,
      ...emails.map((email) => email.address).filter(allowed),
    ]),
  ];
  const from = reply
    ? allowed(reply.address)
      ? reply.address
      : ""
    : (fixed[0] ?? "");
  const subject =
    reply &&
    (/^re:/i.test(reply.subject) ? reply.subject : `Re: ${reply.subject}`);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    if (!allowed(field("from"))) {
      setError("Choose an authorized From address.");
      return;
    }
    requestKey.current ||= Array.from(
      crypto.getRandomValues(new Uint32Array(4)),
    ).join("-");
    setBusy(true);
    setError("");
    try {
      const result = await sendMail(
        apiBaseUrl,
        separateSecret ? field("secret") : apiSecret,
        {
          from: field("from"),
          to: field("to")
            .split(",")
            .map((address) => address.trim()),
          subject: field("subject"),
          [html ? "html" : "text"]: String(form.get("body")),
          replyToId: reply?.id,
        },
        requestKey.current,
      );
      if (result.status === "accepted") {
        onAccepted();
        return;
      }
      if (result.status === "failed") requestKey.current = "";
      setError(result.error || "Check Sent before trying again.");
    } catch {
      setError("No confirmation received. Check Sent before resending.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={reply ? "Reply" : "New message"}
      className="mail-dialog"
      onClose={() => !busy && onClose()}
    >
      <form
        onSubmit={submit}
        onChange={(event) => {
          if (event.target.getAttribute("name") !== "secret")
            requestKey.current = "";
        }}
      >
        <fieldset className="compose-fields" disabled={busy}>
          <label>
            From
            {domains.length ? (
              <input
                name="from"
                type="email"
                defaultValue={from}
                required
                list="mailbox-options"
                placeholder={`name${domains[0].slice(1)}`}
                autoCapitalize="none"
                autoComplete="off"
              />
            ) : (
              <select
                name="from"
                required
                defaultValue={
                  fixed.find((value) => value === from.toLowerCase()) ?? ""
                }
              >
                <option value="" disabled>
                  Choose an address
                </option>
                {fixed.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            )}
          </label>
          <datalist id="mailbox-options">
            {choices.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
          {domains.length > 0 && <p>Allowed senders · {senders.join(", ")}</p>}
          <label>
            To
            <input
              name="to"
              type="email"
              multiple
              required
              autoCapitalize="none"
              placeholder="Separate addresses with commas"
              defaultValue={
                reply ? reply.replyTo || senderAddress(reply.sender) : ""
              }
            />
          </label>
          <label>
            Subject
            <input
              name="subject"
              defaultValue={subject}
              maxLength={255}
              required
            />
          </label>
          <div className="compose-format">
            <label htmlFor="compose-body">Message</label>
            <label>
              <input
                type="checkbox"
                name="html"
                checked={html}
                onChange={(event) => setHtml(event.target.checked)}
              />{" "}
              HTML source
            </label>
          </div>
          <textarea
            id="compose-body"
            name="body"
            rows={7}
            required
            placeholder={html ? "Enter HTML source" : "Write a message…"}
          />
          {separateSecret && (
            <label>
              Send secret
              <input
                name="secret"
                type="password"
                autoComplete="off"
                required
                placeholder="Required for this message"
              />
            </label>
          )}
        </fieldset>
        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="button"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button className="button primary" disabled={busy}>
            <Icon name="send" size={16} /> {busy ? "Sending…" : "Send"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
