import { useEffect, useState } from "react";
import { sentDetail, sentPage } from "../api";
import { useAppContext } from "../context";
import { useTheme } from "../theme";
import type { OutgoingMessage, SentItem, SentPage } from "../types";
import { emailDocument, fullDate, shortDate } from "../utils";
import Icon from "./Icon";
import Modal from "./Modal";

function SentBody({ item }: { item: SentItem }) {
  const { apiBaseUrl, apiSecret } = useAppContext();
  const { theme } = useTheme();
  const [message, setMessage] = useState<OutgoingMessage>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    sentDetail(apiBaseUrl, apiSecret, item.id, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setMessage(data);
        setError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [apiBaseUrl, apiSecret, item.id]);
  return (
    <div className="sent-detail">
      <h3>{item.subject}</h3>
      <p>From {item.sender}</p>
      <p>To {item.to.join(", ")}</p>
      <p>
        {fullDate(item.createdAt)} · {item.status}
      </p>
      {error ? (
        <div role="alert">Couldn’t load message.</div>
      ) : !message ? (
        <p>Loading…</p>
      ) : message.html ? (
        <iframe
          sandbox=""
          referrerPolicy="no-referrer"
          title="Sent email"
          srcDoc={emailDocument(message.html, theme === "dark")}
        />
      ) : (
        <pre>{message.text}</pre>
      )}
    </div>
  );
}

export default function Sent({
  onClose,
  accepted,
}: {
  onClose: () => void;
  accepted: boolean;
}) {
  const { apiBaseUrl, apiSecret } = useAppContext();
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<SentPage>();
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<SentItem>();
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    sentPage(apiBaseUrl, apiSecret, page, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setResult(data);
        setError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [apiBaseUrl, apiSecret, page, version]);

  return (
    <Modal title="Sent" className="mail-dialog" onClose={onClose}>
      {selected ? (
        <>
          <button
            className="text-button"
            onClick={() => setSelected(undefined)}
          >
            <Icon name="back" size={16} /> Back to sent
          </button>
          <SentBody item={selected} />
        </>
      ) : (
        <>
          {accepted && (
            <div className="mail-success" role="status">
              <Icon name="check" size={16} /> Message accepted by the provider.
            </div>
          )}
          <p className="modal-description">
            Accepted messages may still bounce. Check with your provider if the
            status is unknown.
          </p>
          {error ? (
            <div className="inline-error" role="alert">
              Couldn’t load sent messages.
            </div>
          ) : result?.page !== page ? (
            <p role="status">Loading…</p>
          ) : result.items.length === 0 ? (
            <p className="sent-empty">No sent messages yet.</p>
          ) : (
            result.items.map((item) => (
              <button
                className="sent-row"
                key={item.id}
                onClick={() => setSelected(item)}
              >
                <span className="truncate">{item.to.join(", ")}</span>
                <time dateTime={item.createdAt}>
                  {shortDate(item.createdAt)}
                </time>
                <strong className="truncate">{item.subject}</strong>
                <span className={`sent-status ${item.status}`}>
                  {item.status}
                </span>
              </button>
            ))
          )}
          <div className="modal-actions">
            <button
              className="icon-button"
              aria-label="Refresh sent"
              onClick={() => {
                setError(false);
                setVersion(version + 1);
              }}
            >
              <Icon name="refresh" size={16} />
            </button>
            <button
              className="button"
              disabled={page === 1 || error}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </button>
            <button
              className="button"
              disabled={!result?.hasMore || page !== result.page || error}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
