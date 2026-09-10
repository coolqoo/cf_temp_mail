import { useEffect, useRef, useState } from "react";
import { useAppContext } from "../context";
import type { Email } from "../types";
import { useTheme } from "../theme";
import {
  senderName,
  senderAddress,
  senderColor,
  fullDate,
  safeLink,
} from "../utils";
import Icon from "./Icon";
import CopyButton from "./CopyButton";
import Modal from "./Modal";
import "./DetailPane.css";

// Email documents remain isolated, with active content and external resources blocked.
function emailDocument(html: string, dark: boolean) {
  const darkStyles = dark
    ? "html{color-scheme:dark}body{background:#111b2c!important;color:#d9e2f2!important}body *:not(a):not(img):not(svg):not(path){color:inherit!important;background-color:transparent!important;background-image:none!important;border-color:#34425a!important}a{color:#93b4ff!important}"
    : "";
  const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><style>html{color-scheme:light;overflow-wrap:anywhere}body{margin:0;padding:20px;box-sizing:border-box;font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#334155;background:white}img,svg,video{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#2563eb}${darkStyles}</style>`;
  return `<!doctype html><html><head>${policy}</head><body>${html}</body></html>`;
}

export default function DetailPane({ onBack }: { onBack: () => void }) {
  const {
    selectedEmailDetail,
    selectedEmailId,
    isLoadingDetail,
    detailError,
    refreshDetail,
  } = useAppContext();
  const headingRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selectedEmailId && window.matchMedia("(max-width: 899px)").matches)
      headingRef.current?.focus();
  }, [selectedEmailId]);
  return (
    <section className="detail-pane" aria-label="Message reader">
      <div
        className="reader-focus-anchor"
        tabIndex={-1}
        ref={headingRef}
        aria-label="Message reader"
      />
      {isLoadingDetail ? (
        <>
          <div className="detail-toolbar">
            <button className="button mobile-back" onClick={onBack}>
              <Icon name="back" size={17} /> Inbox
            </button>
            <span className="toolbar-label">Loading message…</span>
          </div>
          <div
            className="detail-loading"
            role="status"
            aria-label="Loading message"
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
        />
      ) : (
        <>
          <div className="detail-toolbar">
            <button className="button mobile-back" onClick={onBack}>
              <Icon name="back" size={17} /> Inbox
            </button>
            <span className="toolbar-label">YOUR READING SPACE</span>
            <Icon name="mail" size={16} />
          </div>
          <div className="reader-empty">
            <div className="reader-empty-art">
              <span />
              <span />
              <div>
                <Icon name={detailError ? "info" : "mail"} size={35} />
              </div>
            </div>
            <span className="section-kicker">
              {detailError ? "LET’S TRY THAT AGAIN" : "MESSAGE READER"}
            </span>
            <h2>{detailError ? "Message unavailable" : "Select a message"}</h2>
            <p>
              {detailError || "Open an email from your inbox to read it here."}
            </p>
            {detailError && (
              <button className="button" onClick={refreshDetail}>
                <Icon name="refresh" size={16} /> Try again
              </button>
            )}
            <span className="reader-empty-footer">
              <Icon name="shield" size={14} /> Your mail stays yours.
            </span>
          </div>
        </>
      )}
    </section>
  );
}

function MessageContent({
  email,
  onBack,
}: {
  email: Email;
  onBack: () => void;
}) {
  const {
    emails,
    selectEmail,
    markAsRead,
    markOpenedEmailRead,
    removeEmail,
    isMutating,
    updatingReadIds,
  } = useAppContext();
  const { theme } = useTheme();
  const updatingRead = updatingReadIds.includes(email.id);
  useEffect(() => {
    const markVisible = () => {
      if (document.visibilityState === "visible")
        markOpenedEmailRead(email.id, email.isRead);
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
  const index = emails.findIndex((item) => item.id === email.id);
  const nextEmail = index < 0 ? emails[0] : emails[index + 1];
  const name = senderName(email.sender);
  const verificationLink = safeLink(email.verificationLink);
  const tabsRef = useRef<HTMLDivElement>(null);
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
        <button className="button mobile-back" onClick={onBack}>
          <Icon name="back" size={17} /> Inbox
        </button>
        <span className="message-position">
          {index >= 0 ? (
            <>
              MESSAGE <span>{String(index + 1).padStart(2, "0")}</span>
              <span className="position-divider">/</span>
              {String(emails.length).padStart(2, "0")}
            </>
          ) : (
            "OPEN MESSAGE"
          )}
        </span>
        <div className="detail-toolbar-actions">
          <button
            className="icon-button"
            aria-label="Previous message"
            title="Previous message"
            disabled={index <= 0 || isMutating}
            onClick={() => selectEmail(emails[index - 1].id)}
          >
            <Icon
              name="chevron"
              size={16}
              style={{ transform: "rotate(180deg)" }}
            />
          </button>
          <button
            className="icon-button"
            aria-label="Next message"
            title="Next message"
            disabled={!nextEmail || isMutating}
            onClick={() => nextEmail && selectEmail(nextEmail.id)}
          >
            <Icon name="chevron" size={16} />
          </button>
          <span className="toolbar-divider" />
          <button
            className="icon-button delete-button"
            aria-label="Delete message"
            title="Delete message"
            onClick={() => {
              setDeleteError("");
              setConfirmDelete(true);
            }}
            disabled={isMutating || updatingRead}
          >
            <Icon name="trash" size={17} />
          </button>
        </div>
      </div>
      <div className="message-content-scroll">
        <div className="message-heading">
          <div className="message-eyebrow">
            <span className={`read-badge ${!email.isRead ? "is-unread" : ""}`}>
              <span />
              {email.isRead ? "Read" : "Unread"}
            </span>
            <span className="received-label">RECEIVED MESSAGE</span>
          </div>
          <h2>{email.subject || "(no subject)"}</h2>
          <div className="sender-detail">
            <span
              className={`sender-avatar sender-avatar-large ${senderColor(email.sender)}`}
            >
              {name.slice(0, 1).toUpperCase()}
            </span>
            <div className="sender-detail-text">
              <strong>{name}</strong>
              <span>{senderAddress(email.sender)}</span>
            </div>
            <CopyButton
              value={senderAddress(email.sender)}
              label="Copy sender address"
            />
          </div>
          <div className="message-metadata">
            <div>
              <span>To</span>
              <span className="recipient-address">
                {email.toAddress || email.address}
              </span>
              <CopyButton
                value={email.toAddress || email.address}
                label="Copy recipient address"
              />
            </div>
            <div>
              <span>Date</span>
              <time dateTime={email.receivedAt}>
                {fullDate(email.receivedAt)}
              </time>
            </div>
          </div>
        </div>
        {(email.verificationCode || verificationLink) && (
          <div className="verification-card">
            <span className="verification-icon">
              <Icon name="key" size={21} />
            </span>
            <div>
              <span className="section-kicker">
                {email.verificationCode
                  ? "VERIFICATION CODE"
                  : "VERIFICATION LINK"}
              </span>
              {email.verificationCode && (
                <strong>{email.verificationCode}</strong>
              )}
              {verificationLink && (
                <a
                  href={verificationLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="verification-link"
                >
                  Open verification link <Icon name="external" size={13} />
                </a>
              )}
            </div>
            {email.verificationCode && (
              <CopyButton
                value={email.verificationCode}
                label="Copy code"
                showLabel
              />
            )}
          </div>
        )}
        <div className="message-view-controls">
          <div
            className="content-tabs"
            role="tablist"
            aria-label="Message format"
            ref={tabsRef}
            onKeyDown={chooseTab}
          >
            <button
              id="html-tab"
              role="tab"
              aria-selected={mode === "html"}
              aria-controls="message-body"
              tabIndex={mode === "html" ? 0 : -1}
              data-mode="html"
              disabled={!email.htmlBody}
              className={mode === "html" ? "active" : ""}
              onClick={() => setMode("html")}
            >
              <Icon name="code" size={14} /> HTML
            </button>
            <button
              id="text-tab"
              role="tab"
              aria-selected={mode === "text"}
              aria-controls="message-body"
              tabIndex={mode === "text" ? 0 : -1}
              data-mode="text"
              className={mode === "text" ? "active" : ""}
              onClick={() => setMode("text")}
            >
              <Icon name="text" size={14} /> Plain text
            </button>
          </div>
          <button
            className="read-status-switch"
            role="switch"
            aria-label="Message read"
            aria-checked={email.isRead}
            aria-busy={updatingRead}
            title={email.isRead ? "Mark as unread" : "Mark as read"}
            disabled={isMutating || updatingRead}
            onClick={() => markAsRead(email.id, !email.isRead)}
          >
            {updatingRead && <Icon name="refresh" size={13} className="spin" />}
            <span>{email.isRead ? "Read" : "Unread"}</span>
            <span className="switch-track" aria-hidden="true">
              <span />
            </span>
          </button>
        </div>
        <div
          className={`message-body ${mode === "html" ? "html-body" : ""}`}
          id="message-body"
          role="tabpanel"
          aria-labelledby={`${mode}-tab`}
          tabIndex={0}
        >
          {mode === "html" && email.htmlBody ? (
            <iframe
              className="html-viewer"
              srcDoc={emailDocument(email.htmlBody, theme === "dark")}
              sandbox=""
              referrerPolicy="no-referrer"
              title="Email HTML content"
            />
          ) : (
            <div className="text-viewer">
              {email.textBody ||
                "This message has no plain text version. Switch to HTML to read its contents."}
            </div>
          )}
        </div>
        <div className="message-footer">
          <Icon name="shield" size={13} />
          <span>
            {mode === "html"
              ? "Safe view · external images and scripts are blocked"
              : "Original message · plain text"}
          </span>
          <CopyButton value={email.id} label="Copy message ID" />
        </div>
      </div>
      {confirmDelete && (
        <Modal
          title="Delete this message?"
          onClose={() => {
            if (!isMutating) setConfirmDelete(false);
          }}
        >
          <div className="delete-modal-icon">
            <Icon name="trash" size={25} />
          </div>
          <p className="modal-description">
            This permanently removes the message from your inbox. This action
            can’t be undone.
          </p>
          {deleteError && (
            <div
              className="inline-error"
              role="alert"
              style={{ marginTop: 16 }}
            >
              {deleteError}
            </div>
          )}
          <div className="delete-message-summary">
            <strong>{email.subject || "(no subject)"}</strong>
            <span>{name}</span>
          </div>
          <div className="modal-actions">
            <button
              className="button"
              onClick={() => setConfirmDelete(false)}
              disabled={isMutating}
              autoFocus
            >
              Keep message
            </button>
            <button
              className="button danger"
              onClick={async () => {
                if (await removeEmail(email.id)) setConfirmDelete(false);
                else
                  setDeleteError(
                    "Couldn’t delete this message. Please try again.",
                  );
              }}
              disabled={isMutating}
            >
              {isMutating ? "Deleting…" : "Delete message"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
