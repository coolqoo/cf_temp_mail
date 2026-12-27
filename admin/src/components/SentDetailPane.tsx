import { useEffect, useState } from "react";
import { sentDetail } from "../api";
import { useAppContext } from "../context";
import { useI18n } from "../i18n";
import { useTheme } from "../theme";
import type { SentDetail, SentItem } from "../types";
import { emailDocument, fullDate } from "../utils";
import CopyButton from "./CopyButton";
import Icon from "./Icon";
import "./DetailPane.css";

export default function SentDetailPane({
  item,
  onBack,
  onCompose,
}: {
  item: SentItem | null;
  onBack: () => void;
  onCompose?: () => void;
}) {
  const { t } = useI18n();

  if (!item) {
    return (
      <section className="detail-pane" aria-label={t.sentDetail.regionLabel}>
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
            {t.sentDetail.sentReader}
          </span>
        </div>
        <div className="reader-empty">
          <div className="reader-empty-icon">
            <Icon name="send" size={22} />
          </div>
          <h2>{t.sentDetail.selectTitle}</h2>
          <p>{t.sentDetail.selectDesc}</p>
          {onCompose && (
            <button type="button" className="button" onClick={onCompose}>
              <Icon name="compose" size={15} />
              {t.sentDetail.writeMessage}
            </button>
          )}
        </div>
      </section>
    );
  }

  return <SentContent key={item.id} item={item} onBack={onBack} />;
}

function SentContent({ item, onBack }: { item: SentItem; onBack: () => void }) {
  const { apiBaseUrl, apiSecret } = useAppContext();
  const { theme } = useTheme();
  const { locale, t } = useI18n();
  const [detail, setDetail] = useState<SentDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    sentDetail(apiBaseUrl, apiSecret, item.id, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setDetail(data);
        setError("");
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          err instanceof Error ? err.message : t.sentDetail.loadError,
        );
      });
    return () => controller.abort();
  }, [apiBaseUrl, apiSecret, item.id, t.sentDetail.loadError]);

  const status = detail?.status ?? item.status;

  return (
    <section className="detail-pane" aria-label={t.sentDetail.regionLabel}>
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
          <span className={`sent-status-label ${status}`}>
            {t.sentDetail.status[status]}
          </span>
        </div>
        <span className="detail-toolbar-label tabular">
          {fullDate(item.createdAt, locale, t.common.unknownDate)}
        </span>
      </div>

      <div className="detail-scroll">
        <header className="message-header">
          <div className="message-subject-row">
            <h2>{item.subject || t.common.noSubject}</h2>
          </div>
          <div className="message-meta-list">
            <div className="message-meta-item">
              <span className="message-meta-label">{t.sentDetail.from}</span>
              <span className="message-meta-value mono">{item.sender}</span>
              <CopyButton value={item.sender} label={t.sentDetail.copySender} />
            </div>
            <div className="message-meta-item">
              <span className="message-meta-label">{t.sentDetail.to}</span>
              <span className="message-meta-value">{item.to.join(", ")}</span>
              <CopyButton
                value={item.to.join(", ")}
                label={t.sentDetail.copyRecipients}
              />
            </div>
            <div className="message-meta-item">
              <span className="message-meta-label">{t.sentDetail.date}</span>
              <time
                className="message-meta-value tabular"
                dateTime={item.createdAt}
              >
                {fullDate(item.createdAt, locale, t.common.unknownDate)}
              </time>
            </div>
          </div>
        </header>

        {detail && (
          <div className="sent-ids">
            <div className="sent-id-row">
              <span>{t.sentDetail.submissionId}</span>
              <code>{detail.id}</code>
              <CopyButton
                value={detail.id}
                label={t.sentDetail.copySubmissionId}
              />
            </div>
            {detail.providerId && (
              <div className="sent-id-row">
                <span>{t.sentDetail.providerId}</span>
                <code>{detail.providerId}</code>
                <CopyButton
                  value={detail.providerId}
                  label={t.sentDetail.copyProviderId}
                />
              </div>
            )}
            {detail.messageId && (
              <div className="sent-id-row">
                <span>{t.sentDetail.messageId}</span>
                <code>{detail.messageId}</code>
                <CopyButton
                  value={detail.messageId}
                  label={t.sentDetail.copyMessageId}
                />
              </div>
            )}
          </div>
        )}

        {error ? (
          <div className="message-body-wrap">
            <div className="inline-banner error" role="alert">
              <Icon name="alert" size={16} />
              <span>{error}</span>
            </div>
          </div>
        ) : !detail ? (
          <div className="detail-loading" role="status">
            <div className="skeleton line" />
            <div className="skeleton line long" />
            <div className="skeleton loading-block" />
          </div>
        ) : detail.message.html ? (
          <div className="message-body-wrap is-html">
            <iframe
              className="html-viewer"
              sandbox=""
              referrerPolicy="no-referrer"
              title={t.sentDetail.iframeTitle}
              srcDoc={emailDocument(detail.message.html, theme === "dark")}
            />
          </div>
        ) : (
          <div className="message-body-wrap">
            <pre className="sent-pre-viewer">{detail.message.text}</pre>
          </div>
        )}

        <footer className="message-footer">
          <span className="message-footer-note">
            <Icon name="info" size={13} />
            <span>{t.sentDetail.bounceDisclaimer}</span>
          </span>
        </footer>
      </div>
    </section>
  );
}
