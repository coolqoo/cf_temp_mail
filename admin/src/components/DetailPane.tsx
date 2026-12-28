import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  useAppActions,
  useEmailDetail,
  useEmailList,
  useMailboxes,
} from "../context";
import { useI18n } from "../i18n";
import { useTheme } from "../theme";
import type { Email } from "../types";
import {
  emailDocument,
  fullDate,
  isValidBareEmail,
  safeLink,
  senderAddress,
  senderColor,
  senderName,
} from "../utils";
import CopyButton from "./CopyButton";
import Icon from "./Icon";
import "./DetailPane.css";

const DetailPane = memo(function DetailPane({
  onBack,
  onReply,
  onCompose,
}: {
  onBack: () => void;
  onReply?: (email: Email) => void;
  onCompose?: () => void;
}) {
  const {
    selectedEmailDetail,
    selectedEmailId,
    isLoadingDetail,
    detailError,
  } = useEmailDetail();
  const { refreshDetail } = useAppActions();
  const { t } = useI18n();

  const anchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selectedEmailId && window.matchMedia("(max-width: 767px)").matches) {
      anchorRef.current?.focus();
    }
  }, [selectedEmailId]);

  return (
    <section className="detail-pane" aria-label={t.detail.regionLabel}>
      <div
        className="reader-focus-anchor"
        tabIndex={-1}
        ref={anchorRef}
        aria-label={t.detail.regionLabel}
      />
      {isLoadingDetail ? (
        <>
          <div className="detail-toolbar">
            <button
              type="button"
              className="button ghost compact mobile-back-btn"
              onClick={onBack}
            >
              <Icon name="back" size={16} />
              {t.common.back}
            </button>
            <span className="detail-toolbar-label">
              {t.detail.loadingMessage}
            </span>
          </div>
          <div
            className="detail-loading"
            role="status"
            aria-label={t.detail.loadingMessage}
          >
            <div className="skeleton line" />
            <div className="skeleton line long" />
            <div className="skeleton loading-block" />
            <div className="skeleton line" />
            <div className="skeleton line long" />
          </div>
        </>
      ) : selectedEmailDetail ? (
        <MessageContent
          key={selectedEmailDetail.id}
          email={selectedEmailDetail}
          onBack={onBack}
          onReply={onReply}
        />
      ) : (
        <>
          <div className="detail-toolbar">
            <button
              type="button"
              className="button ghost compact mobile-back-btn"
              onClick={onBack}
            >
              <Icon name="back" size={16} />
              {t.common.back}
            </button>
            <span className="detail-toolbar-label">{t.detail.readingPane}</span>
          </div>
          <div className="reader-empty">
            <div className="reader-empty-icon">
              <Icon name={detailError ? "alert" : "mail"} size={22} />
            </div>
            <h2>
              {detailError ? t.detail.messageUnavailable : t.detail.selectToRead}
            </h2>
            <p>{detailError || t.detail.selectToReadDesc}</p>
            {detailError ? (
              <button
                type="button"
                className="button"
                onClick={refreshDetail}
              >
                <Icon name="refresh" size={15} />
                {t.common.retry}
              </button>
            ) : (
              onCompose && (
                <button
                  type="button"
                  className="button"
                  onClick={onCompose}
                >
                  <Icon name="compose" size={15} />
                  {t.detail.writeMessage}
                </button>
              )
            )}
          </div>
        </>
      )}
    </section>
  );
});

export default DetailPane;

function MessagePositionLabel({ emailId }: { emailId: string }) {
  const { emails } = useEmailList();
  const { t } = useI18n();
  const index = emails.findIndex((item) => item.id === emailId);

  return (
    <span className="detail-toolbar-label tabular">
      {index >= 0
        ? t.detail.messageOf(index + 1, emails.length)
        : t.detail.openMessage}
    </span>
  );
}

function MessageNavButtons({
  emailId,
  disabled,
}: {
  emailId: string;
  disabled: boolean;
}) {
  const { emails } = useEmailList();
  const { selectEmail } = useAppActions();
  const { t } = useI18n();
  const index = emails.findIndex((item) => item.id === emailId);
  const prevEmail = index > 0 ? emails[index - 1] : undefined;
  const nextEmail = index >= 0 ? emails[index + 1] : emails[0];

  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-label={t.detail.prevMessage}
        title={t.detail.prevMessage}
        disabled={!prevEmail || disabled}
        onClick={() => prevEmail && selectEmail(prevEmail.id)}
      >
        <Icon
          name="chevron"
          size={16}
          style={{ transform: "rotate(180deg)" }}
        />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label={t.detail.nextMessage}
        title={t.detail.nextMessage}
        disabled={!nextEmail || disabled}
        onClick={() => nextEmail && selectEmail(nextEmail.id)}
      >
        <Icon name="chevron" size={16} />
      </button>
    </>
  );
}

function MessageContent({
  email,
  onBack,
  onReply,
}: {
  email: Email;
  onBack: () => void;
  onReply?: (email: Email) => void;
}) {
  const { isMutating, updatingReadIds } = useEmailDetail();
  const { savedMailboxes } = useMailboxes();
  const { markAsRead, markOpenedEmailRead, removeEmail, addMailbox } =
    useAppActions();
  const { theme } = useTheme();
  const { locale, t } = useI18n();
  const updatingRead = updatingReadIds.includes(email.id);

  useEffect(() => {
    const markVisible = () => {
      if (document.visibilityState === "visible") {
        markOpenedEmailRead(email.id, email.isRead);
      }
    };
    const frame = requestAnimationFrame(markVisible);
    document.addEventListener("visibilitychange", markVisible);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", markVisible);
    };
  }, [email.id, email.isRead, markOpenedEmailRead]);

  const [mode, setMode] = useState<"html" | "text">(
    email.htmlBody ? "html" : "text",
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const tabsRef = useRef<HTMLDivElement>(null);

  const name = senderName(email.sender, t.common.unknownSender);
  const addr = senderAddress(email.sender);
  const verificationLink = safeLink(email.verificationLink);

  const rawRecipient = (email.toAddress || email.address)?.trim() ?? "";
  const envelopeAddress = (
    isValidBareEmail(rawRecipient) ? rawRecipient : senderAddress(rawRecipient)
  )
    .trim()
    .toLowerCase();
  const canPinEnvelope = useMemo(
    () =>
      isValidBareEmail(envelopeAddress) &&
      !savedMailboxes.some((mb) => mb.address === envelopeAddress),
    [envelopeAddress, savedMailboxes],
  );
  const htmlDocument = useMemo(
    () =>
      mode === "html" && email.htmlBody
        ? emailDocument(email.htmlBody, theme === "dark")
        : "",
    [mode, email.htmlBody, theme],
  );

  const chooseTab = (event: React.KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? email.htmlBody
          ? "html"
          : "text"
        : event.key === "End"
          ? "text"
          : mode === "html"
            ? "text"
            : email.htmlBody
              ? "html"
              : "text";
    setMode(next);
    tabsRef.current
      ?.querySelector<HTMLButtonElement>(`[data-mode="${next}"]`)
      ?.focus();
  };

  return (
    <>
      <div className="detail-toolbar">
        <div className="detail-toolbar-left">
          <button
            type="button"
            className="button ghost compact mobile-back-btn"
            onClick={onBack}
          >
            <Icon name="back" size={16} />
            {t.common.back}
          </button>
          <MessagePositionLabel emailId={email.id} />
        </div>
        <div className="detail-toolbar-actions">
          {onReply && (
            <button
              type="button"
              className="button compact"
              onClick={() => onReply(email)}
              disabled={isMutating}
            >
              <Icon name="reply" size={14} />
              {t.detail.reply}
            </button>
          )}
          <MessageNavButtons emailId={email.id} disabled={isMutating} />
          <span className="toolbar-sep" aria-hidden="true" />
          <button
            type="button"
            className="icon-button danger-hover"
            aria-label={t.detail.deleteMessage}
            title={t.detail.deleteMessage}
            disabled={isMutating || updatingRead}
            onClick={() => {
              setDeleteError("");
              setConfirmDelete((prev) => !prev);
            }}
          >
            <Icon name="trash" size={16} />
          </button>
        </div>
      </div>

      {confirmDelete && (
        <div
          className="inline-confirm-bar"
          role="alertdialog"
          aria-label={t.detail.deleteConfirmAria}
        >
          <div className="inline-confirm-text">
            <Icon name="alert" size={16} />
            <span>{deleteError || t.detail.deleteConfirmText}</span>
          </div>
          <div className="inline-confirm-actions">
            <button
              type="button"
              className="button compact"
              disabled={isMutating}
              autoFocus
              onClick={() => {
                setConfirmDelete(false);
                setDeleteError("");
              }}
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              className="button danger compact"
              disabled={isMutating}
              onClick={async () => {
                const ok = await removeEmail(email.id);
                if (ok) setConfirmDelete(false);
                else setDeleteError(t.detail.deleteError);
              }}
            >
              {isMutating ? t.common.deleting : t.common.delete}
            </button>
          </div>
        </div>
      )}

      <div className="detail-scroll">
        <header className="message-header">
          <div className="message-subject-row">
            <h2>{email.subject || t.common.noSubject}</h2>
          </div>

          <div className="message-sender-row">
            <span
              className={`sender-avatar large ${senderColor(email.sender)}`}
              aria-hidden="true"
            >
              {name.slice(0, 1).toUpperCase()}
            </span>
            <div className="message-sender-info">
              <strong>{name}</strong>
              <span>{addr}</span>
            </div>
            <CopyButton value={addr} label={t.detail.copySender} />
          </div>

          <div className="message-meta-list">
            <div className="message-meta-item">
              <span className="message-meta-label">{t.detail.to}</span>
              <span className="message-meta-value">
                {email.toAddress || email.address}
              </span>
              <CopyButton
                value={email.toAddress || email.address}
                label={t.detail.copyRecipient}
              />
              {canPinEnvelope && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => addMailbox(envelopeAddress)}
                >
                  <Icon name="pin" size={13} />
                  {t.detail.pinMailbox}
                </button>
              )}
            </div>
            <div className="message-meta-item">
              <span className="message-meta-label">{t.detail.date}</span>
              <time
                className="message-meta-value tabular"
                dateTime={email.receivedAt}
              >
                {fullDate(email.receivedAt, locale, t.common.unknownDate)}
              </time>
            </div>
          </div>
        </header>

        {(email.verificationCode || verificationLink) && (
          <div className="verification-callout">
            <div className="verification-callout-body">
              <span className="verification-callout-label">
                {email.verificationCode
                  ? t.detail.verificationCode
                  : t.detail.verificationLink}
              </span>
              {email.verificationCode && (
                <span className="verification-code-value mono">
                  {email.verificationCode}
                </span>
              )}
              {verificationLink && (
                <a
                  href={verificationLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="verification-link-row"
                >
                  {t.detail.openVerificationLink}
                  <Icon name="external" size={13} />
                </a>
              )}
            </div>
            {email.verificationCode && (
              <CopyButton
                value={email.verificationCode}
                label={t.detail.copyCode}
                showLabel
              />
            )}
          </div>
        )}

        <div className="message-view-bar">
          <div
            className="segmented-control"
            role="tablist"
            aria-label={t.detail.formatLabel}
            ref={tabsRef}
            onKeyDown={chooseTab}
          >
            <button
              id="html-tab"
              type="button"
              role="tab"
              aria-selected={mode === "html"}
              aria-controls="message-body-panel"
              tabIndex={mode === "html" ? 0 : -1}
              data-mode="html"
              disabled={!email.htmlBody}
              className={mode === "html" ? "active" : ""}
              onClick={() => setMode("html")}
            >
              <Icon name="code" size={14} />
              {t.detail.html}
            </button>
            <button
              id="text-tab"
              type="button"
              role="tab"
              aria-selected={mode === "text"}
              aria-controls="message-body-panel"
              tabIndex={mode === "text" ? 0 : -1}
              data-mode="text"
              className={mode === "text" ? "active" : ""}
              onClick={() => setMode("text")}
            >
              <Icon name="text" size={14} />
              {t.detail.plainText}
            </button>
          </div>

          <button
            type="button"
            className="switch-control"
            role="switch"
            aria-label={t.detail.readSwitchAria}
            aria-checked={email.isRead}
            aria-busy={updatingRead}
            disabled={isMutating || updatingRead}
            onClick={() => markAsRead(email.id, !email.isRead)}
          >
            {updatingRead && <Icon name="refresh" size={13} className="spin" />}
            <span>{email.isRead ? t.detail.read : t.detail.unread}</span>
            <span className="switch-track" aria-hidden="true">
              <span />
            </span>
          </button>
        </div>

        <div
          className={`message-body-wrap${mode === "html" && email.htmlBody ? " is-html" : ""}`}
          id="message-body-panel"
          role="tabpanel"
          aria-labelledby={`${mode}-tab`}
          tabIndex={0}
        >
          {mode === "html" && email.htmlBody ? (
            <iframe
              className="html-viewer"
              srcDoc={htmlDocument}
              sandbox=""
              referrerPolicy="no-referrer"
              title={t.detail.iframeTitle}
            />
          ) : (
            <pre className="text-viewer">
              {email.textBody || t.detail.noPlainText}
            </pre>
          )}
        </div>

        <footer className="message-footer">
          <span className="message-footer-note">
            <Icon name="shield" size={13} />
            <span>
              {mode === "html"
                ? t.detail.sandboxedNote
                : t.detail.plainTextNote}
            </span>
          </span>
          <CopyButton
            value={email.id}
            label={t.detail.copyId}
            showLabel
            compact
          />
        </footer>
      </div>
    </>
  );
}
