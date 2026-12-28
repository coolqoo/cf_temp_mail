import { memo, useMemo, useRef, useState, type FormEvent } from "react";
import { sendMail } from "../api";
import { useAuth, useMailboxes } from "../context";
import { useI18n } from "../i18n";
import { reserveSubmission } from "../submissionKeys";
import type { Email, MailConfig, OutgoingMessage } from "../types";
import { senderAddress, senderMatchesConfig, senderName } from "../utils";
import Icon from "./Icon";
import "./ComposePane.css";

const ComposePane = memo(function ComposePane({
  config,
  reply,
  defaultFrom,
  onClose,
  onAccepted,
}: {
  config: MailConfig;
  reply?: Email;
  defaultFrom?: string;
  onClose: () => void;
  onAccepted: () => void;
}) {
  const { apiBaseUrl, apiSecret } = useAuth();
  const { savedMailboxes, discoveredAddresses } = useMailboxes();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [html, setHtml] = useState(false);
  const pendingKeys = useRef(new Map<string, string>());

  const { senders, separateSecret } = config;
  const fixed = useMemo(
    () => senders.filter((value) => !value.startsWith("*@")),
    [senders],
  );
  const domains = useMemo(
    () => senders.filter((value) => value.startsWith("*@")),
    [senders],
  );
  const allowed = (from: string) => senderMatchesConfig(senders, from);

  const choices = useMemo(() => {
    const isAllowed = (from: string) => senderMatchesConfig(senders, from);
    return [
      ...new Set([
        ...fixed,
        ...savedMailboxes.map((mb) => mb.address).filter(isAllowed),
        ...discoveredAddresses.filter((addr) => addr && isAllowed(addr)),
      ]),
    ];
  }, [senders, fixed, savedMailboxes, discoveredAddresses]);

  const replyToAddress = reply ? senderAddress(reply.toAddress) : "";
  const initialFrom = reply
    ? allowed(reply.address)
      ? reply.address
      : allowed(replyToAddress)
        ? replyToAddress
        : ""
    : defaultFrom && allowed(defaultFrom)
      ? defaultFrom
      : (fixed[0] ?? "");

  const initialSubject = reply
    ? /^re:/i.test(reply.subject)
      ? reply.subject
      : `Re: ${reply.subject}`
    : "";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    const fromValue = field("from");
    if (!allowed(fromValue)) {
      setError(t.compose.unauthorizedFrom);
      return;
    }
    const message: OutgoingMessage = {
      from: fromValue,
      to: [
        ...new Set(
          field("to")
            .split(",")
            .map((address) => address.trim())
            .filter(Boolean),
        ),
      ],
      subject: field("subject"),
      [html ? "html" : "text"]: String(form.get("body")),
      replyToId: reply?.id,
    };
    const submission = reserveSubmission(pendingKeys.current, message);
    setBusy(true);
    setError("");
    try {
      const result = await sendMail(
        apiBaseUrl,
        separateSecret ? field("secret") : apiSecret,
        message,
        submission.key,
      );
      if (result.status === "accepted") {
        onAccepted();
        return;
      }
      if (result.status === "failed") submission.clearFailed();
      setError(result.error || t.compose.checkSentError);
    } catch {
      setError(t.compose.noConfirmationError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="compose-pane"
      aria-label={reply ? t.compose.replyRegionAria : t.compose.newRegionAria}
    >
      <div className="detail-toolbar">
        <div className="detail-toolbar-left">
          <button
            type="button"
            className="button ghost compact mobile-back-btn"
            onClick={onClose}
            disabled={busy}
          >
            <Icon name="back" size={16} />
            {t.common.back}
          </button>
          <strong style={{ fontSize: "var(--text-base)" }}>
            {reply ? t.compose.reply : t.compose.newMessage}
          </strong>
        </div>
        <button
          type="button"
          className="button ghost compact"
          onClick={onClose}
          disabled={busy}
        >
          <Icon name="close" size={15} />
          {t.compose.discard}
        </button>
      </div>

      {reply && (
        <div className="compose-context-strip">
          <Icon name="reply" size={14} />
          <span className="truncate">
            {t.compose.replyingTo}{" "}
            <strong>{senderName(reply.sender, t.common.unknownSender)}</strong>:{" "}
            {reply.subject || t.common.noSubject}
          </span>
        </div>
      )}

      <form className="compose-form" onSubmit={submit}>
        <div className="compose-scroll">
          <fieldset className="compose-fieldset" disabled={busy}>
            <div className="compose-row">
              <label htmlFor="compose-from">{t.compose.from}</label>
              {domains.length > 0 ? (
                <input
                  id="compose-from"
                  name="from"
                  type="email"
                  defaultValue={initialFrom}
                  required
                  list="compose-mailbox-options"
                  placeholder={`name${domains[0].slice(1)}`}
                  autoCapitalize="none"
                  autoComplete="off"
                />
              ) : (
                <select
                  id="compose-from"
                  name="from"
                  required
                  defaultValue={
                    fixed.find(
                      (value) => value.toLowerCase() === initialFrom.toLowerCase(),
                    ) ?? ""
                  }
                >
                  <option value="" disabled>
                    {t.compose.chooseAddress}
                  </option>
                  {fixed.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              )}
              <datalist id="compose-mailbox-options">
                {choices.map((value) => (
                  <option key={value} value={value} />
                ))}
              </datalist>
            </div>
            {domains.length > 0 && (
              <p className="compose-allowed-note">
                {t.compose.allowedSenders(senders.join(", "))}
              </p>
            )}

            <div className="compose-row">
              <label htmlFor="compose-to">{t.compose.to}</label>
              <input
                id="compose-to"
                name="to"
                type="email"
                multiple
                required
                autoCapitalize="none"
                placeholder={t.compose.toPlaceholder}
                defaultValue={
                  reply ? reply.replyTo || senderAddress(reply.sender) : ""
                }
              />
            </div>

            <div className="compose-row">
              <label htmlFor="compose-subject">{t.compose.subject}</label>
              <input
                id="compose-subject"
                name="subject"
                defaultValue={initialSubject}
                maxLength={255}
                required
                placeholder={t.compose.subjectPlaceholder}
              />
            </div>

            {separateSecret && (
              <div className="compose-row">
                <label htmlFor="compose-secret">{t.compose.sendSecret}</label>
                <input
                  id="compose-secret"
                  name="secret"
                  type="password"
                  autoComplete="off"
                  required
                  placeholder={t.compose.sendSecretPlaceholder}
                />
              </div>
            )}

            <div className="compose-body-header">
              <label htmlFor="compose-body">{t.compose.message}</label>
              <div
                className="segmented-control"
                role="group"
                aria-label={t.compose.formatLabel}
              >
                <button
                  type="button"
                  className={!html ? "active" : ""}
                  aria-pressed={!html}
                  onClick={() => setHtml(false)}
                >
                  {t.compose.plainText}
                </button>
                <button
                  type="button"
                  className={html ? "active" : ""}
                  aria-pressed={html}
                  onClick={() => setHtml(true)}
                >
                  {t.compose.htmlSource}
                </button>
              </div>
            </div>

            <textarea
              id="compose-body"
              name="body"
              className={`compose-textarea${html ? " is-html" : ""}`}
              required
              placeholder={
                html ? t.compose.htmlPlaceholder : t.compose.bodyPlaceholder
              }
            />
          </fieldset>
        </div>

        {error && (
          <div className="compose-error-wrap">
            <div className="inline-banner error" role="alert">
              <Icon name="alert" size={16} />
              <span>{error}</span>
            </div>
          </div>
        )}

        <footer className="compose-footer">
          <button
            type="button"
            className="button"
            onClick={onClose}
            disabled={busy}
          >
            {t.common.cancel}
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            <Icon name="send" size={14} />
            {busy ? t.compose.sending : t.compose.sendMessage}
          </button>
        </footer>
      </form>
    </section>
  );
});

export default ComposePane;
