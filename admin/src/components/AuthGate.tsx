import { useState, type FormEvent } from "react";
import { fetchEmails } from "../api";
import { useAppActions, useEmailList } from "../context";
import { useI18n } from "../i18n";
import CornerControls from "./CornerControls";
import Icon, { Brand } from "./Icon";
import "./AuthGate.css";

export default function AuthGate() {
  const { error } = useEmailList();
  const { login, clearError } = useAppActions();
  const { t } = useI18n();
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [localError, setLocalError] = useState("");
  const [connecting, setConnecting] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError("");
    clearError();
    let validUrl: URL;
    try {
      const value = url.trim();
      validUrl = new URL(value.includes("://") ? value : `https://${value}`);
      if (
        !["http:", "https:"].includes(validUrl.protocol) ||
        validUrl.username ||
        validUrl.password ||
        validUrl.search ||
        validUrl.hash
      )
        throw new Error();
    } catch {
      setLocalError(t.auth.invalidUrl);
      return;
    }
    if (!secret.trim()) {
      setLocalError(t.auth.missingSecret);
      return;
    }
    setConnecting(true);
    const baseUrl = validUrl.href.replace(/\/+$/, "");
    try {
      await fetchEmails(baseUrl, secret.trim(), {
        pageSize: 1,
        includeTotal: false,
        signal: AbortSignal.timeout(15000),
      });
      login(baseUrl, secret.trim());
    } catch (err) {
      setLocalError(
        err instanceof Error && err.message === "Unauthorized"
          ? t.auth.unauthorized
          : t.auth.networkError,
      );
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="auth-page">
      <header className="auth-topbar">
        <Brand />
        <CornerControls />
      </header>
      <main className="auth-center">
        <section className="auth-card" aria-labelledby="auth-title">
          <h1 id="auth-title">{t.auth.title}</h1>
          <p className="auth-description">{t.auth.description}</p>
          <form onSubmit={submit} className="auth-form">
            <div className="auth-field">
              <label htmlFor="api-url">{t.auth.apiUrlLabel}</label>
              <div className="auth-input-wrap">
                <Icon name="globe" size={16} />
                <input
                  id="api-url"
                  type="text"
                  inputMode="url"
                  autoComplete="url"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={t.auth.apiUrlPlaceholder}
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  disabled={connecting}
                />
              </div>
              <span className="auth-hint">{t.auth.apiUrlHint}</span>
            </div>
            <div className="auth-field">
              <label htmlFor="api-secret">{t.auth.apiSecretLabel}</label>
              <div className="auth-input-wrap">
                <Icon name="key" size={16} />
                <input
                  id="api-secret"
                  type={showSecret ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder={t.auth.apiSecretPlaceholder}
                  required
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  disabled={connecting}
                />
                <button
                  type="button"
                  className="icon-button"
                  aria-label={showSecret ? t.auth.hideSecret : t.auth.showSecret}
                  aria-pressed={showSecret}
                  onClick={() => setShowSecret(!showSecret)}
                >
                  <Icon name="eye" size={16} />
                </button>
              </div>
            </div>
            {(localError || error) && (
              <div className="inline-banner error" role="alert">
                <Icon name="alert" size={16} />
                <span>{localError || error}</span>
              </div>
            )}
            <button
              type="submit"
              className="button primary auth-submit"
              disabled={connecting}
            >
              {connecting ? (
                <>
                  <Icon name="refresh" className="spin" size={16} />
                  {t.auth.connecting}
                </>
              ) : (
                <>
                  {t.auth.connect}
                  <Icon name="arrow" size={16} />
                </>
              )}
            </button>
          </form>
          <p className="auth-storage">
            <Icon name="shield" size={15} />
            <span>{t.auth.storageNote}</span>
          </p>
        </section>
      </main>
    </div>
  );
}
