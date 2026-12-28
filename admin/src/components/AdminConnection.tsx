import { useState } from "react";
import { useAppActions, useAuth, useMailboxes } from "../context";
import { useI18n } from "../i18n";
import { useTheme } from "../theme";
import type { MailConfig } from "../types";
import { endpointHost } from "../utils";
import CopyButton from "./CopyButton";
import Icon from "./Icon";

export default function AdminConnection({
  config,
  configError,
  configLoaded,
  onOpenOutbound,
}: {
  config: MailConfig | null;
  configError: boolean;
  configLoaded: boolean;
  onOpenOutbound: () => void;
}) {
  const { apiBaseUrl } = useAuth();
  const { autoRefresh } = useMailboxes();
  const { setAutoRefresh, logout } = useAppActions();
  const { theme, setTheme } = useTheme();
  const { locale, setLocale, t } = useI18n();
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  return (
    <div className="admin-page">
      <header className="admin-page-header">
        <div>
          <h1>{t.connection.title}</h1>
          <p>{t.connection.description}</p>
        </div>
      </header>

      <section className="admin-section">
        <div className="admin-section-head">
          <div>
            <h2>{t.connection.serverEndpoint}</h2>
            <p>{t.connection.serverEndpointDesc}</p>
          </div>
        </div>

        <div className="connection-kv">
          <div className="connection-kv-row">
            <div className="connection-kv-label">
              <strong>{t.connection.host}</strong>
              <span>{t.connection.hostDesc}</span>
            </div>
            <div className="connection-kv-value">
              <code>{endpointHost(apiBaseUrl)}</code>
            </div>
          </div>

          <div className="connection-kv-row">
            <div className="connection-kv-label">
              <strong>{t.connection.apiBaseUrl}</strong>
              <span>{t.connection.apiBaseUrlDesc}</span>
            </div>
            <div className="connection-kv-value">
              <code>{apiBaseUrl}</code>
              <CopyButton
                value={apiBaseUrl}
                label={t.connection.copyApiUrl}
              />
            </div>
          </div>

          <div className="connection-kv-row">
            <div className="connection-kv-label">
              <strong>{t.connection.outboundMail}</strong>
              <span>{t.connection.outboundMailDesc}</span>
            </div>
            <div className="connection-kv-value">
              <span>
                {!configLoaded
                  ? t.connection.checking
                  : configError
                    ? t.connection.outboundLoadError
                    : config
                      ? t.connection.outboundEnabled(config.senders.length)
                      : t.connection.outboundDisabled}
              </span>
              <button
                type="button"
                className="text-button"
                onClick={onOpenOutbound}
              >
                {t.connection.configure}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="admin-section">
        <div className="admin-section-head">
          <div>
            <h2>{t.connection.preferences}</h2>
            <p>{t.connection.preferencesDesc}</p>
          </div>
        </div>

        <div className="connection-kv">
          <div className="connection-kv-row">
            <div className="connection-kv-label">
              <strong>{t.connection.language}</strong>
              <span>{t.connection.languageDesc}</span>
            </div>
            <div
              className="segmented-control"
              role="group"
              aria-label={t.connection.languageGroupAria}
            >
              <button
                type="button"
                className={locale === "zh" ? "active" : ""}
                aria-pressed={locale === "zh"}
                onClick={() => setLocale("zh")}
              >
                中文
              </button>
              <button
                type="button"
                className={locale === "en" ? "active" : ""}
                aria-pressed={locale === "en"}
                onClick={() => setLocale("en")}
              >
                English
              </button>
            </div>
          </div>

          <div className="connection-kv-row">
            <div className="connection-kv-label">
              <strong>{t.connection.appearance}</strong>
              <span>{t.connection.appearanceDesc}</span>
            </div>
            <div
              className="segmented-control"
              role="group"
              aria-label={t.connection.themeGroupAria}
            >
              <button
                type="button"
                className={theme === "light" ? "active" : ""}
                aria-pressed={theme === "light"}
                onClick={() => setTheme("light")}
              >
                <Icon name="sun" size={14} />
                {t.connection.light}
              </button>
              <button
                type="button"
                className={theme === "dark" ? "active" : ""}
                aria-pressed={theme === "dark"}
                onClick={() => setTheme("dark")}
              >
                <Icon name="moon" size={14} />
                {t.connection.dark}
              </button>
            </div>
          </div>

          <div className="connection-kv-row">
            <div className="connection-kv-label">
              <strong>{t.connection.autoRefresh}</strong>
              <span>{t.connection.autoRefreshDesc}</span>
            </div>
            <button
              type="button"
              className="switch-control"
              role="switch"
              aria-checked={autoRefresh}
              aria-label={t.connection.autoRefreshAria}
              onClick={() => setAutoRefresh(!autoRefresh)}
            >
              <span className="switch-track" aria-hidden="true">
                <span />
              </span>
              <span>{autoRefresh ? t.common.on : t.common.off}</span>
            </button>
          </div>
        </div>
      </section>

      <section className="admin-section">
        <div className="admin-section-head">
          <div>
            <h2>{t.connection.session}</h2>
            <p>{t.connection.sessionDesc}</p>
          </div>
        </div>

        {confirmDisconnect ? (
          <div
            className="admin-confirm-strip"
            role="alertdialog"
            aria-label={t.connection.disconnectConfirmAria}
          >
            <div>
              <Icon name="alert" size={16} />
              <span>
                {t.connection.disconnectConfirmPrefix}
                <strong>{endpointHost(apiBaseUrl)}</strong>
                {t.connection.disconnectConfirmSuffix}
              </span>
            </div>
            <div>
              <button
                type="button"
                className="button compact"
                autoFocus
                onClick={() => setConfirmDisconnect(false)}
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                className="button danger compact"
                onClick={() => {
                  if (history.state?.tmReader) {
                    history.replaceState(
                      { ...history.state, tmReader: false },
                      "",
                    );
                  }
                  logout();
                }}
              >
                <Icon name="logout" size={14} />
                {t.connection.disconnect}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <button
              type="button"
              className="button danger-outline"
              onClick={() => setConfirmDisconnect(true)}
            >
              <Icon name="logout" size={15} />
              {t.connection.disconnectServer}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
