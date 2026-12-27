import { useEffect, useRef, useState } from "react";
import { useAppContext } from "../context";
import InboxList from "./InboxList";
import DetailPane from "./DetailPane";
import Modal from "./Modal";
import Icon, { Brand } from "./Icon";
import ThemeToggle from "./ThemeToggle";
import Compose from "./Compose";
import MailSettings from "./MailSettings";
import Sent from "./Sent";
import { mailConfig } from "../api";
import type { Email, MailConfig } from "../types";
import { endpointHost } from "../utils";
import "./InboxShell.css";
import "./Outbound.css";

export default function InboxShell() {
  const {
    logout,
    error,
    clearError,
    apiBaseUrl,
    apiSecret,
    selectedEmailId,
    selectEmail,
    refreshList,
    pollNewEmails,
    isLoadingList,
    lastUpdated,
  } = useAppContext();
  const [settings, setSettings] = useState(false);
  const [config, setConfig] = useState<MailConfig | null>(null);
  const [configError, setConfigError] = useState(false);
  const [configVersion, setConfigVersion] = useState(0);
  const [dialog, setDialog] = useState<
    "compose" | "sent" | "accepted" | "mail-settings" | Email | null
  >(null);
  useEffect(() => {
    const controller = new AbortController();
    mailConfig(apiBaseUrl, apiSecret, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setConfig(data);
        setConfigError(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setConfig(null);
        setConfigError(true);
      });
    return () => controller.abort();
  }, [apiBaseUrl, apiSecret, configVersion]);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const previousSelection = useRef(selectedEmailId);
  useEffect(() => {
    if (previousSelection.current && !selectedEmailId) {
      if (history.state?.tempMailMessage) history.back();
      listRef.current
        ?.querySelector<HTMLButtonElement>(".email-row")
        ?.focus({ preventScroll: true });
    }
    previousSelection.current = selectedEmailId;
  }, [selectedEmailId]);
  useEffect(() => {
    const onBack = () => selectEmail(null);
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [selectEmail]);
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void pollNewEmails();
    }, 30000);
    return () => clearInterval(timer);
  }, [autoRefresh, pollNewEmails]);
  const openEmail = (id: string) => {
    if (
      window.matchMedia("(max-width: 899px)").matches &&
      !history.state?.tempMailMessage
    )
      history.pushState({ ...history.state, tempMailMessage: true }, "");
    selectEmail(id);
  };
  const back = () => {
    if (history.state?.tempMailMessage) history.back();
    else selectEmail(null);
  };
  const disconnect = () => {
    if (history.state?.tempMailMessage)
      history.replaceState({ ...history.state, tempMailMessage: false }, "");
    logout();
  };
  return (
    <div className={`inbox-shell ${selectedEmailId ? "has-selection" : ""}`}>
      <a className="skip-link" href="#mailbox">
        Skip to inbox
      </a>
      <header className="workspace-header">
        <div className="header-brand">
          <Brand />
          <span className="header-divider" />
          <span className="header-caption">MAIL ADMIN</span>
        </div>
        <div className="header-right">
          <span className="endpoint-badge" title={apiBaseUrl}>
            <span className="status-dot" />
            {endpointHost(apiBaseUrl)}
          </span>
          <ThemeToggle />
          <button
            className="icon-button settings-button"
            onClick={() => setSettings(true)}
            aria-label="Connection settings"
            title="Connection settings"
          >
            <Icon name="settings" size={19} />
          </button>
        </div>
      </header>
      <main className="inbox-main" id="mailbox">
        <div className={`page-heading${config ? " has-mail" : ""}`}>
          <div>
            <h1>Inbox</h1>
            <p>All incoming mail, in one place.</p>
          </div>
          <div className="inbox-toolbar">
            <button
              className="auto-refresh"
              role="switch"
              aria-label="Auto-refresh"
              aria-checked={autoRefresh}
              onClick={() => setAutoRefresh(!autoRefresh)}
              title="Refresh the inbox every 30 seconds"
            >
              <span className="switch-track" aria-hidden="true">
                <span />
              </span>
              Auto-refresh
            </button>
            <button
              className="button refresh-button"
              onClick={refreshList}
              disabled={isLoadingList}
            >
              <Icon
                name="refresh"
                size={16}
                className={isLoadingList ? "spin" : ""}
              />
              <span>{isLoadingList ? "Refreshing" : "Refresh"}</span>
            </button>
            {config && (
              <div className="mail-actions">
                <button
                  className="icon-button"
                  aria-label="Outbound mail settings"
                  title="Outbound mail settings"
                  onClick={() => setDialog("mail-settings")}
                >
                  <Icon name="settings" size={16} />
                </button>
                <button className="button" onClick={() => setDialog("sent")}>
                  <Icon name="send" size={16} /> Sent
                </button>
                <button
                  className="button primary"
                  onClick={() => setDialog("compose")}
                >
                  <Icon name="compose" size={16} /> Compose
                </button>
              </div>
            )}
          </div>
        </div>
        {error && (
          <div className="inline-error workspace-error" role="alert">
            <Icon name="info" size={18} />
            <span>{error}</span>
            <button className="text-button" onClick={refreshList}>
              Refresh
            </button>
            <button
              className="icon-button"
              onClick={clearError}
              aria-label="Dismiss error"
            >
              <Icon name="close" size={17} />
            </button>
          </div>
        )}
        <div className="mail-workbench">
          <InboxList listRef={listRef} onOpen={openEmail} />
          <DetailPane onBack={back} onReply={config ? setDialog : undefined} />
        </div>
        <footer className="workspace-footer">
          <span>
            <span className="status-dot" />
            {lastUpdated
              ? `Updated ${lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
              : "Connecting to your inbox…"}
          </span>
          <span>
            <Icon name="shield" size={13} /> Private connection
          </span>
        </footer>
      </main>
      {dialog === "mail-settings" && (
        <MailSettings
          onClose={() => setDialog(null)}
          onSaved={() => setConfigVersion((value) => value + 1)}
        />
      )}
      {config &&
        dialog &&
        dialog !== "mail-settings" &&
        (dialog === "sent" || dialog === "accepted" ? (
          <Sent
            accepted={dialog === "accepted"}
            onClose={() => setDialog(null)}
          />
        ) : (
          <Compose
            config={config}
            reply={dialog === "compose" ? undefined : dialog}
            onClose={() => setDialog(null)}
            onAccepted={() => setDialog("accepted")}
          />
        ))}
      {settings && (
        <Modal title="Connection settings" onClose={() => setSettings(false)}>
          <div className="settings-icon">
            <Icon name="globe" size={25} />
          </div>
          <p className="modal-description">
            Your inbox connects directly to your Temp Mail server.
          </p>
          {configError && (
            <p className="inline-error" role="alert">
              Couldn’t load sending options. Check the Worker configuration and
              reload.
            </p>
          )}
          <div className="connection-detail">
            <span>API ENDPOINT</span>
            <strong>{endpointHost(apiBaseUrl)}</strong>
            <code>{apiBaseUrl}</code>
          </div>
          <div className="settings-note">
            <Icon name="shield" size={17} />
            <p>
              Your API secret stays in this browser. Disconnect to remove the
              saved connection.
            </p>
          </div>
          <button
            className="auto-refresh"
            role="switch"
            aria-label="Auto-refresh inbox"
            aria-checked={autoRefresh}
            onClick={() => setAutoRefresh(!autoRefresh)}
            title="Refresh the inbox every 30 seconds"
          >
            <span className="switch-track" aria-hidden="true">
              <span />
            </span>
            Auto-refresh inbox every 30 seconds
          </button>
          <button
            className="button settings-outbound-button"
            onClick={() => {
              setSettings(false);
              setDialog("mail-settings");
            }}
          >
            <Icon name="send" size={16} />
            Outbound mail settings
          </button>
          <div className="modal-actions">
            <button className="button" onClick={() => setSettings(false)}>
              Close
            </button>
            <button className="button primary" onClick={disconnect}>
              <Icon name="logout" size={16} />
              Disconnect
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
