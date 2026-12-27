import { useEffect, useRef, useState, type FormEvent } from "react";
import { getMailSettings, MailSettingsConflict, saveMailSettings } from "../api";
import { useAppContext } from "../context";
import { useI18n } from "../i18n";
import type {
  MailProviderInput,
  MailSettings as MailSettingsData,
  ProviderType,
} from "../types";
import Icon from "./Icon";

interface ProviderRow {
  key: string;
  name: string;
  type: ProviderType;
  host: string;
  port: string;
  security: "tls" | "starttls";
  username: string;
  endpoint: string;
  secret: string;
  showSecret: boolean;
  hasSecret: boolean;
  savedIdentity: string | null;
}

interface RouteRow {
  key: string;
  pattern: string;
  provider: string;
}

function identity(row: ProviderRow) {
  return JSON.stringify([row.name.trim(), row.type]);
}

function canKeepSecret(row: ProviderRow) {
  return row.hasSecret && row.savedIdentity === identity(row);
}

function requiresSecret(row: ProviderRow) {
  return row.type !== "cloudflare" && !canKeepSecret(row);
}

function toProviderRows(settings: MailSettingsData): ProviderRow[] {
  return Object.entries(settings.providers).map(([name, provider], index) => {
    const row: ProviderRow = {
      key: `p-${index}-${name}`,
      name,
      type: provider.type,
      host: provider.type === "smtp" ? provider.host : "",
      port: provider.type === "smtp" ? String(provider.port) : "465",
      security: provider.type === "smtp" ? provider.security : "tls",
      username: provider.type === "smtp" ? provider.username : "",
      endpoint: provider.type === "custom" ? provider.endpoint : "",
      secret: "",
      showSecret: false,
      hasSecret: provider.hasSecret,
      savedIdentity: null,
    };
    row.savedIdentity = identity(row);
    return row;
  });
}

function toRouteRows(
  settings: MailSettingsData,
  providers: ProviderRow[],
): RouteRow[] {
  return Object.entries(settings.routes).map(([pattern, provider], index) => ({
    key: `r-${index}-${pattern}`,
    pattern,
    provider: providers.find((row) => row.name === provider)?.key ?? "",
  }));
}

export default function AdminOutbound({ onSaved }: { onSaved: () => void }) {
  const { apiBaseUrl, apiSecret } = useAppContext();
  const { t } = useI18n();
  const nextId = useRef(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");
  const [savedNotice, setSavedNotice] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);

  const [enabled, setEnabled] = useState(false);
  const [rateLimit, setRateLimit] = useState("10");
  const [providers, setProviders] = useState<ProviderRow[]>([]);
  const [routes, setRoutes] = useState<RouteRow[]>([]);
  const [capabilities, setCapabilities] = useState<
    MailSettingsData["capabilities"] | null
  >(null);

  function applySettings(data: MailSettingsData) {
    setEnabled(data.enabled);
    setRateLimit(String(data.rateLimit));
    const rows = toProviderRows(data);
    setProviders(rows);
    setRoutes(toRouteRows(data, rows));
    setCapabilities(data.capabilities);
    setUpdatedAt(data.updatedAt);
    setConflict(false);
    setFormError("");
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    getMailSettings(apiBaseUrl, apiSecret, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        applySettings(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(
          err instanceof Error ? err.message : t.outbound.loadError,
        );
        setLoading(false);
      });
    return () => controller.abort();
  }, [apiBaseUrl, apiSecret, reloadVersion, t.outbound.loadError]);

  const providerOptions = providers.filter((item) => item.name.trim());

  function updateProvider(key: string, patch: Partial<ProviderRow>) {
    setSavedNotice("");
    setProviders((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...patch };
        return identity(next) === identity(row)
          ? next
          : { ...next, secret: "", showSecret: false };
      }),
    );
  }

  function addProvider() {
    setSavedNotice("");
    const id = ++nextId.current;
    setProviders((prev) => [
      ...prev,
      {
        key: `new-p-${id}`,
        name: `provider_${id}`,
        type: "smtp",
        host: "",
        port: "465",
        security: "tls",
        username: "",
        endpoint: "",
        secret: "",
        showSecret: false,
        hasSecret: false,
        savedIdentity: null,
      },
    ]);
  }

  function removeProvider(key: string) {
    setSavedNotice("");
    setProviders((prev) => prev.filter((row) => row.key !== key));
    setRoutes((prev) =>
      prev.map((route) =>
        route.provider === key ? { ...route, provider: "" } : route,
      ),
    );
  }

  function updateRoute(key: string, patch: Partial<RouteRow>) {
    setSavedNotice("");
    setRoutes((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function addRoute() {
    setSavedNotice("");
    const id = ++nextId.current;
    setRoutes((prev) => [
      ...prev,
      {
        key: `new-r-${id}`,
        pattern: "",
        provider: providerOptions[0]?.key ?? "",
      },
    ]);
  }

  function removeRoute(key: string) {
    setSavedNotice("");
    setRoutes((prev) => prev.filter((row) => row.key !== key));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || conflict) return;
    setFormError("");
    setSavedNotice("");

    const parsedLimit = Number(rateLimit);
    if (
      !Number.isInteger(parsedLimit) ||
      parsedLimit < 1 ||
      parsedLimit > 10000
    ) {
      setFormError(t.outbound.errRateLimit);
      return;
    }

    const providerPayload: Record<string, MailProviderInput> = {};
    for (const row of providers) {
      const name = row.name.trim();
      if (name === "__proto__" || !/^[a-zA-Z0-9_-]{1,64}$/.test(name)) {
        setFormError(t.outbound.errProviderName(row.name));
        return;
      }
      if (Object.hasOwn(providerPayload, name)) {
        setFormError(t.outbound.errDuplicateProvider(name));
        return;
      }
      if (requiresSecret(row) && !row.secret) {
        setFormError(t.outbound.errMissingCredential(name));
        return;
      }
      if (row.type === "resend") {
        providerPayload[name] = row.secret
          ? { type: "resend", secret: row.secret }
          : { type: "resend" };
      } else if (row.type === "smtp") {
        const port = Number(row.port);
        if (!row.host.trim()) {
          setFormError(t.outbound.errMissingHost(name));
          return;
        }
        if (
          !Number.isInteger(port) ||
          port < 1 ||
          port > 65535 ||
          port === 25
        ) {
          setFormError(t.outbound.errInvalidPort(name));
          return;
        }
        if (!row.username.trim()) {
          setFormError(t.outbound.errMissingUsername(name));
          return;
        }
        providerPayload[name] = {
          type: "smtp",
          host: row.host.trim(),
          port,
          security: row.security,
          username: row.username,
          ...(row.secret ? { secret: row.secret } : {}),
        };
      } else if (row.type === "custom") {
        if (!row.endpoint.trim()) {
          setFormError(t.outbound.errMissingEndpoint(name));
          return;
        }
        providerPayload[name] = {
          type: "custom",
          endpoint: row.endpoint.trim(),
          ...(row.secret ? { secret: row.secret } : {}),
        };
      } else {
        providerPayload[name] = { type: "cloudflare" };
      }
    }

    const routePayload: Record<string, string> = {};
    for (const row of routes) {
      const pattern = row.pattern.trim().toLowerCase();
      if (!pattern) {
        setFormError(t.outbound.errEmptyRoute);
        return;
      }
      if (Object.hasOwn(routePayload, pattern)) {
        setFormError(t.outbound.errDuplicateRoute(pattern));
        return;
      }
      const target = providers
        .find((provider) => provider.key === row.provider)
        ?.name.trim();
      if (!target || !Object.hasOwn(providerPayload, target)) {
        setFormError(t.outbound.errInvalidRouteProvider(pattern));
        return;
      }
      routePayload[pattern] = target;
    }

    if (enabled && Object.keys(routePayload).length === 0) {
      setFormError(t.outbound.errNoRoutesWhenEnabled);
      return;
    }

    setSaving(true);
    try {
      const updated = await saveMailSettings(apiBaseUrl, apiSecret, {
        enabled,
        updatedAt,
        rateLimit: parsedLimit,
        providers: providerPayload,
        routes: routePayload,
      });
      applySettings(updated);
      setSavedNotice(t.outbound.savedNotice);
      onSaved();
    } catch (err) {
      if (err instanceof MailSettingsConflict) setConflict(true);
      setFormError(
        err instanceof Error ? err.message : t.outbound.errSaveFailed,
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="admin-page" onSubmit={submit}>
      <header className="admin-page-header">
        <div>
          <h1>{t.outbound.title}</h1>
          <p>{t.outbound.description}</p>
        </div>
        <div className="admin-header-actions">
          <button
            type="button"
            className="button"
            disabled={loading || saving}
            onClick={() => {
              setSavedNotice("");
              setReloadVersion((v) => v + 1);
            }}
          >
            <Icon name="refresh" size={14} className={loading ? "spin" : ""} />
            {t.outbound.reload}
          </button>
          <button
            type="submit"
            className="button primary"
            disabled={loading || !!loadError || saving || conflict}
          >
            {saving ? t.outbound.saving : t.outbound.saveChanges}
          </button>
        </div>
      </header>

      {loading ? (
        <div
          className="admin-rows"
          role="status"
          aria-label={t.outbound.loadingAria}
        >
          <div className="skeleton line" />
          <div className="skeleton line long" />
          <div className="skeleton loading-block" />
        </div>
      ) : loadError ? (
        <div className="inline-banner error" role="alert">
          <Icon name="alert" size={16} />
          <span>{loadError}</span>
          <button
            type="button"
            className="text-button"
            onClick={() => setReloadVersion((v) => v + 1)}
          >
            {t.common.retry}
          </button>
        </div>
      ) : (
        <>
          {capabilities && !capabilities.encryptionConfigured && (
            <div className="inline-banner warning" role="alert">
              <Icon name="alert" size={16} />
              <span>
                {t.outbound.encryptionWarningPrefix}
                <code>CONFIG_ENCRYPTION_KEY</code>
                {t.outbound.encryptionWarningSuffix}
              </span>
            </div>
          )}

          {capabilities?.separateSecret && (
            <div className="inline-banner info">
              <Icon name="shield" size={16} />
              <span>
                {t.outbound.separateSecretPrefix}
                <code>SEND_SECRET</code>
                {t.outbound.separateSecretMiddle}
                <code>POST /api/send</code>
                {t.outbound.separateSecretSuffix}
              </span>
            </div>
          )}

          {savedNotice && (
            <div className="inline-banner success" role="status">
              <Icon name="checkCircle" size={16} />
              <span>{savedNotice}</span>
            </div>
          )}

          {formError && (
            <div className="inline-banner error" role="alert">
              <Icon name="alert" size={16} />
              <span>{formError}</span>
              {conflict && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setSavedNotice("");
                    setReloadVersion((v) => v + 1);
                  }}
                >
                  {t.outbound.reloadDiscard}
                </button>
              )}
            </div>
          )}

          <fieldset className="admin-fieldset" disabled={saving}>
            <section className="admin-section">
              <div className="admin-section-head">
                <div>
                  <h2>{t.outbound.general}</h2>
                  <p>{t.outbound.generalDesc}</p>
                </div>
              </div>
              <div className="admin-general-row">
                <button
                  type="button"
                  className="switch-control"
                  role="switch"
                  aria-label={t.outbound.enableAria}
                  aria-checked={enabled}
                  onClick={() => {
                    setSavedNotice("");
                    setEnabled(!enabled);
                  }}
                >
                  <span className="switch-track" aria-hidden="true">
                    <span />
                  </span>
                  <span>
                    {enabled ? t.outbound.enabled : t.outbound.disabled}
                  </span>
                </button>

                <label className="admin-inline-number">
                  <span>{t.outbound.rateLimit}</span>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    step={1}
                    required
                    className="tabular"
                    value={rateLimit}
                    onChange={(event) => {
                      setSavedNotice("");
                      setRateLimit(event.target.value);
                    }}
                  />
                </label>
              </div>
            </section>

            <section className="admin-section">
              <div className="admin-section-head">
                <div>
                  <h2>{t.outbound.providers}</h2>
                  <p>{t.outbound.providersDesc}</p>
                </div>
                <button
                  type="button"
                  className="button"
                  onClick={addProvider}
                >
                  <Icon name="plus" size={14} />
                  {t.outbound.addProvider}
                </button>
              </div>

              {providers.length === 0 ? (
                <p className="admin-empty-note">{t.outbound.noProviders}</p>
              ) : (
                <div className="admin-rows">
                  {providers.map((row) => (
                    <div className="provider-row" key={row.key}>
                      <div className="provider-head-grid">
                        <div className="admin-field">
                          <label htmlFor={`p-name-${row.key}`}>
                            {t.outbound.name}
                          </label>
                          <input
                            id={`p-name-${row.key}`}
                            type="text"
                            required
                            autoCapitalize="none"
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="smtp_main"
                            value={row.name}
                            onChange={(event) =>
                              updateProvider(row.key, {
                                name: event.target.value,
                              })
                            }
                          />
                        </div>
                        <div className="admin-field">
                          <label htmlFor={`p-type-${row.key}`}>
                            {t.outbound.type}
                          </label>
                          <select
                            id={`p-type-${row.key}`}
                            value={row.type}
                            onChange={(event) => {
                              const nextType = event.target
                                .value as ProviderType;
                              updateProvider(row.key, {
                                type: nextType,
                                secret: "",
                              });
                            }}
                          >
                            <option value="smtp">SMTP</option>
                            <option value="resend">Resend</option>
                            <option value="custom">Custom HTTPS</option>
                            <option
                              value="cloudflare"
                              disabled={!capabilities?.cloudflareBinding}
                            >
                              Cloudflare EMAIL
                              {!capabilities?.cloudflareBinding
                                ? t.outbound.cloudflareUnbound
                                : ""}
                            </option>
                          </select>
                        </div>
                        <button
                          type="button"
                          className="icon-button danger-hover bordered"
                          aria-label={t.outbound.removeProvider(row.name)}
                          title={t.outbound.removeProviderTitle}
                          onClick={() => removeProvider(row.key)}
                        >
                          <Icon name="trash" size={16} />
                        </button>
                      </div>

                      {row.type === "smtp" && (
                        <>
                          <div className="provider-smtp-grid">
                            <div className="admin-field">
                              <label htmlFor={`p-host-${row.key}`}>
                                {t.outbound.smtpHost}
                              </label>
                              <input
                                id={`p-host-${row.key}`}
                                type="text"
                                required
                                autoCapitalize="none"
                                autoComplete="off"
                                spellCheck={false}
                                placeholder="smtp.example.com"
                                value={row.host}
                                onChange={(event) =>
                                  updateProvider(row.key, {
                                    host: event.target.value,
                                  })
                                }
                              />
                            </div>
                            <div className="admin-field">
                              <label htmlFor={`p-port-${row.key}`}>
                                {t.outbound.port}
                              </label>
                              <input
                                id={`p-port-${row.key}`}
                                type="number"
                                min={1}
                                max={65535}
                                required
                                className="tabular"
                                value={row.port}
                                onChange={(event) => {
                                  const nextPort = event.target.value;
                                  const patch: Partial<ProviderRow> = {
                                    port: nextPort,
                                  };
                                  if (nextPort === "587")
                                    patch.security = "starttls";
                                  else if (nextPort === "465")
                                    patch.security = "tls";
                                  updateProvider(row.key, patch);
                                }}
                              />
                            </div>
                            <div className="admin-field">
                              <label htmlFor={`p-sec-${row.key}`}>
                                {t.outbound.security}
                              </label>
                              <select
                                id={`p-sec-${row.key}`}
                                value={row.security}
                                onChange={(event) =>
                                  updateProvider(row.key, {
                                    security: event.target.value as
                                      | "tls"
                                      | "starttls",
                                  })
                                }
                              >
                                <option value="tls">TLS (465)</option>
                                <option value="starttls">STARTTLS (587)</option>
                              </select>
                            </div>
                          </div>
                          <div className="admin-field">
                            <label htmlFor={`p-user-${row.key}`}>
                              {t.outbound.username}
                            </label>
                            <input
                              id={`p-user-${row.key}`}
                              type="text"
                              required
                              autoCapitalize="none"
                              autoComplete="off"
                              spellCheck={false}
                              placeholder="user@example.com"
                              value={row.username}
                              onChange={(event) =>
                                updateProvider(row.key, {
                                  username: event.target.value,
                                })
                              }
                            />
                          </div>
                        </>
                      )}

                      {row.type === "custom" && (
                        <div className="admin-field">
                          <label htmlFor={`p-url-${row.key}`}>
                            {t.outbound.httpsEndpoint}
                          </label>
                          <input
                            id={`p-url-${row.key}`}
                            type="url"
                            required
                            autoCapitalize="none"
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="https://gateway.example.com/send"
                            value={row.endpoint}
                            onChange={(event) =>
                              updateProvider(row.key, {
                                endpoint: event.target.value,
                              })
                            }
                          />
                        </div>
                      )}

                      {row.type !== "cloudflare" && (
                        <div className="admin-field">
                          <div className="admin-field-label">
                            <label htmlFor={`p-secret-${row.key}`}>
                              {row.type === "smtp"
                                ? t.outbound.smtpPassword
                                : row.type === "resend"
                                  ? t.outbound.resendApiKey
                                  : t.outbound.bearerToken}
                            </label>
                            {canKeepSecret(row) ? (
                              <span className="credential-note saved">
                                {t.outbound.savedKeep}
                              </span>
                            ) : row.hasSecret ? (
                              <span className="credential-note required">
                                {t.outbound.reenterCredential}
                              </span>
                            ) : null}
                          </div>
                          <div className="provider-secret-row">
                            <input
                              id={`p-secret-${row.key}`}
                              type={row.showSecret ? "text" : "password"}
                              autoComplete="new-password"
                              required={requiresSecret(row)}
                              placeholder={
                                requiresSecret(row)
                                  ? t.outbound.enterCredentialPlaceholder
                                  : t.outbound.keepCredentialPlaceholder
                              }
                              value={row.secret}
                              onChange={(event) =>
                                updateProvider(row.key, {
                                  secret: event.target.value,
                                })
                              }
                            />
                            <button
                              type="button"
                              className="icon-button"
                              aria-label={
                                row.showSecret
                                  ? t.outbound.hideSecret
                                  : t.outbound.showSecret
                              }
                              aria-pressed={row.showSecret}
                              onClick={() =>
                                updateProvider(row.key, {
                                  showSecret: !row.showSecret,
                                })
                              }
                            >
                              <Icon name="eye" size={16} />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="admin-section">
              <div className="admin-section-head">
                <div>
                  <h2>{t.outbound.routes}</h2>
                  <p>
                    {t.outbound.routesDescPrefix}
                    <code>*@domain</code>
                    {t.outbound.routesDescSuffix}
                  </p>
                </div>
                <button
                  type="button"
                  className="button"
                  onClick={addRoute}
                  disabled={providerOptions.length === 0}
                >
                  <Icon name="plus" size={14} />
                  {t.outbound.addRoute}
                </button>
              </div>

              {routes.length === 0 ? (
                <p className="admin-empty-note">
                  {t.outbound.noRoutesPrefix}
                  <code>*@example.com</code>
                  {t.outbound.noRoutesSuffix}
                </p>
              ) : (
                <div className="admin-rows">
                  {routes.map((row) => (
                    <div className="route-row-grid" key={row.key}>
                      <input
                        type="text"
                        required
                        aria-label={t.outbound.routePatternAria}
                        autoCapitalize="none"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={t.outbound.routePlaceholder}
                        value={row.pattern}
                        onChange={(event) =>
                          updateRoute(row.key, { pattern: event.target.value })
                        }
                      />
                      <select
                        required
                        aria-label={t.outbound.targetProviderAria}
                        value={row.provider}
                        onChange={(event) =>
                          updateRoute(row.key, { provider: event.target.value })
                        }
                      >
                        <option value="" disabled>
                          {t.outbound.selectProvider}
                        </option>
                        {providerOptions.map((provider) => (
                          <option key={provider.key} value={provider.key}>
                            {provider.name.trim()}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="icon-button danger-hover bordered"
                        aria-label={t.outbound.removeRoute(row.pattern)}
                        title={t.outbound.removeRouteTitle}
                        onClick={() => removeRoute(row.key)}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </fieldset>
        </>
      )}
    </form>
  );
}
