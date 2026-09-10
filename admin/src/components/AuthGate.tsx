import { useState, type FormEvent } from "react";
import { useAppContext } from "../context";
import { fetchEmails } from "../api";
import Icon, { Brand } from "./Icon";
import ThemeToggle from "./ThemeToggle";
import "./AuthGate.css";

export default function AuthGate() {
  const { login, error, clearError } = useAppContext();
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
      setLocalError(
        "Enter a valid HTTP or HTTPS API address, without a query or fragment.",
      );
      return;
    }
    if (!secret.trim()) {
      setLocalError("Enter your API secret to connect.");
      return;
    }
    setConnecting(true);
    const baseUrl = validUrl.href.replace(/\/+$/, "");
    try {
      await fetchEmails(
        baseUrl,
        secret.trim(),
        1,
        1,
        undefined,
        undefined,
        AbortSignal.timeout(15000),
      );
      login(baseUrl, secret.trim());
    } catch (err) {
      setLocalError(
        err instanceof Error && err.message === "Unauthorized"
          ? "That API secret wasn’t accepted. Check it and try again."
          : "We couldn’t reach your mailbox. Check the API address and your connection, then try again.",
      );
    } finally {
      setConnecting(false);
    }
  };
  return (
    <main className="auth-page">
      <header className="auth-topbar">
        <Brand />
        <ThemeToggle />
      </header>
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-symbol">
          <Icon name="inbox" size={27} />
        </div>
        <span className="section-kicker">PRIVATE MAILBOX</span>
        <h1 id="auth-title">Connect your inbox.</h1>
        <p className="auth-description">
          Enter your server address and API secret to access your mail.
        </p>
        <form onSubmit={submit} className="auth-form">
          <div className="field">
            <label htmlFor="api-url">API address</label>
            <div className="input-with-icon">
              <Icon name="globe" size={18} />
              <input
                id="api-url"
                type="text"
                inputMode="url"
                autoComplete="url"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="https://mail.yourdomain.com"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                disabled={connecting}
              />
            </div>
            <span className="field-hint">
              The URL of your Temp Mail Worker.
            </span>
          </div>
          <div className="field">
            <label htmlFor="api-secret">API secret</label>
            <div className="input-with-icon">
              <Icon name="key" size={18} />
              <input
                id="api-secret"
                type={showSecret ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your secret key"
                required
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                disabled={connecting}
              />
              <button
                type="button"
                className="icon-button"
                aria-label={showSecret ? "Hide API secret" : "Show API secret"}
                aria-pressed={showSecret}
                onClick={() => setShowSecret(!showSecret)}
              >
                <Icon name="eye" size={18} />
              </button>
            </div>
          </div>
          {(localError || error) && (
            <div className="inline-error" role="alert">
              <Icon name="info" size={18} />
              <span>{localError || error}</span>
            </div>
          )}
          <button className="button primary auth-submit" disabled={connecting}>
            {connecting ? (
              <>
                <Icon name="refresh" className="spin" size={17} /> Connecting…
              </>
            ) : (
              <>
                Connect to inbox <Icon name="arrow" size={18} />
              </>
            )}
          </button>
        </form>
        <p className="auth-storage">
          <Icon name="shield" size={15} /> Your credentials are saved only in
          this browser.
        </p>
      </section>
      <footer className="auth-footer">
        <Icon name="shield" size={14} /> Private mailbox administration
      </footer>
    </main>
  );
}
