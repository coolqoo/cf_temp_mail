import { useEffect, useRef, useState, type FormEvent } from "react";
import { getMailSettings, MailSettingsConflict, saveMailSettings } from "../api";
import { useAppContext } from "../context";
import type {
  MailProviderInput,
  MailSettings as MailSettingsData,
  ProviderType,
} from "../types";
import Icon from "./Icon";
import Modal from "./Modal";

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

function toRouteRows(settings: MailSettingsData, providers: ProviderRow[]): RouteRow[] {
  return Object.entries(settings.routes).map(([pattern, provider], index) => ({
    key: `r-${index}-${pattern}`,
    pattern,
    // Routes point to an immutable UI key, not a name being edited.
    provider: providers.find((row) => row.name === provider)?.key ?? "",
  }));
}

export default function MailSettings({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => void;
}) {
  const { apiBaseUrl, apiSecret } = useAppContext();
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
      .catch((err) => {
        if (controller.signal.aborted) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : "Couldn’t load outbound mail settings.",
        );
        setLoading(false);
      });
    return () => controller.abort();
  }, [apiBaseUrl, apiSecret, reloadVersion]);

  const providerOptions = providers.filter((item) => item.name.trim());

  function updateProvider(key: string, patch: Partial<ProviderRow>) {
    setSavedNotice("");
    setProviders((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...patch };
        // Changing the provider's name or type creates a new credential slot.
        return identity(next) === identity(row)
          ? next
          : { ...next, secret: "", showSecret: false };
      }),
    );
  }

  function addProvider() {
    setSavedNotice("");
    const id = ++nextId.current;
    const defaultName = `provider_${id}`;
    setProviders((prev) => [
      ...prev,
      {
        key: `new-p-${id}`,
        name: defaultName,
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
      setFormError("Rate limit must be a whole number between 1 and 10000.");
      return;
    }

    const providerPayload: Record<string, MailProviderInput> = {};
    for (const row of providers) {
      const name = row.name.trim();
      if (name === "__proto__" || !/^[a-zA-Z0-9_-]{1,64}$/.test(name)) {
        setFormError(
          `Invalid provider name "${row.name || "(empty)"}". Use letters, digits, "-" or "_".`,
        );
        return;
      }
      if (Object.hasOwn(providerPayload, name)) {
        setFormError(`Duplicate provider name "${name}".`);
        return;
      }
      if (requiresSecret(row) && !row.secret) {
        setFormError(`Enter a secret/password for provider "${name}".`);
        return;
      }
      if (row.type === "resend") {
        providerPayload[name] = row.secret
          ? { type: "resend", secret: row.secret }
          : { type: "resend" };
      } else if (row.type === "smtp") {
        const port = Number(row.port);
        if (!row.host.trim()) {
          setFormError(`Enter an SMTP host for provider "${name}".`);
          return;
        }
        if (
          !Number.isInteger(port) ||
          port < 1 ||
          port > 65535 ||
          port === 25
        ) {
          setFormError(
            `SMTP port for "${name}" must be between 1 and 65535 (excluding port 25).`,
          );
          return;
        }
        if (!row.username.trim()) {
          setFormError(`Enter an SMTP username for provider "${name}".`);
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
          setFormError(`Enter an HTTPS endpoint for provider "${name}".`);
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
        setFormError("Sender route pattern cannot be empty.");
        return;
      }
      if (Object.hasOwn(routePayload, pattern)) {
        setFormError(`Duplicate sender route "${pattern}".`);
        return;
      }
      const target = providers.find((provider) => provider.key === row.provider)?.name.trim();
      if (!target || !Object.hasOwn(providerPayload, target)) {
        setFormError(`Choose a valid provider for route "${pattern}".`);
        return;
      }
      routePayload[pattern] = target;
    }

    if (enabled && Object.keys(routePayload).length === 0) {
      setFormError("Add at least one sender route before enabling outbound mail.");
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
      setSavedNotice("Settings saved.");
      onSaved();
    } catch (err) {
      if (err instanceof MailSettingsConflict) setConflict(true);
      setFormError(
        err instanceof Error
          ? err.message
          : "Couldn’t save outbound mail settings.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title="Outbound mail settings"
      className="mail-dialog settings-dialog"
      onClose={() => !saving && onClose()}
    >
      {loading ? (
        <p role="status" className="modal-description">
          Loading outbound settings…
        </p>
      ) : loadError ? (
        <>
          <div className="inline-error" role="alert">
            <Icon name="info" size={18} />
            <span>{loadError}</span>
          </div>
          <div className="modal-actions">
            <button type="button" className="button" onClick={onClose}>
              Close
            </button>
            <button
              type="button"
              className="button primary"
              onClick={() => setReloadVersion((v) => v + 1)}
            >
              <Icon name="refresh" size={16} /> Retry
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={submit} className="mail-settings-form">
          {capabilities && !capabilities.encryptionConfigured && (
            <div className="settings-banner warning" role="alert">
              <Icon name="info" size={16} />
              <span>
                <code>CONFIG_ENCRYPTION_KEY</code> is not configured on the
                Worker. Set a secret of at least 16 characters before saving
                provider credentials.
              </span>
            </div>
          )}
          {capabilities?.separateSecret && (
            <div className="settings-banner info">
              <Icon name="shield" size={16} />
              <span>
                Separate <code>SEND_SECRET</code> is active for{" "}
                <code>POST /api/send</code>.
              </span>
            </div>
          )}
          {savedNotice && (
            <div className="mail-success" role="status">
              <Icon name="check" size={16} /> {savedNotice}
            </div>
          )}

          <fieldset className="compose-fields" disabled={saving}>
            <div className="settings-general">
              <button
                type="button"
                className="auto-refresh"
                role="switch"
                aria-label="Enable outbound mail"
                aria-checked={enabled}
                onClick={() => {
                  setSavedNotice("");
                  setEnabled(!enabled);
                }}
              >
                <span className="switch-track" aria-hidden="true">
                  <span />
                </span>
                Enable outbound mail
              </button>
              <label className="settings-inline-field">
                <span>Rate limit / 60s</span>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  step={1}
                  required
                  value={rateLimit}
                  onChange={(event) => {
                    setSavedNotice("");
                    setRateLimit(event.target.value);
                  }}
                />
              </label>
            </div>

            <div className="settings-section">
              <div className="settings-section-head">
                <div>
                  <h3>Providers</h3>
                  <p>
                    Credentials are encrypted in D1 and never returned to the
                    browser.
                  </p>
                </div>
                <button
                  type="button"
                  className="button"
                  onClick={addProvider}
                >
                  <Icon name="plus" size={15} /> Add provider
                </button>
              </div>
              {providers.length === 0 ? (
                <p className="settings-empty">No providers configured yet.</p>
              ) : (
                <div className="settings-list">
                  {providers.map((row) => (
                    <div className="provider-card" key={row.key}>
                      <div className="provider-card-head">
                        <label>
                          Name
                          <input
                            type="text"
                            required
                            autoCapitalize="none"
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="smtp_main"
                            value={row.name}
                            onChange={(event) =>
                              updateProvider(row.key, { name: event.target.value })
                            }
                          />
                        </label>
                        <label>
                          Type
                          <select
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
                                ? " (unbound)"
                                : ""}
                            </option>
                          </select>
                        </label>
                        <button
                          type="button"
                          className="icon-button delete-button"
                          aria-label={`Remove provider ${row.name}`}
                          title="Remove provider"
                          onClick={() => removeProvider(row.key)}
                        >
                          <Icon name="trash" size={16} />
                        </button>
                      </div>

                      {row.type === "smtp" && (
                        <div className="provider-grid">
                          <label className="span-2">
                            SMTP host
                            <input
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
                          </label>
                          <label>
                            Port
                            <input
                              type="number"
                              min={1}
                              max={65535}
                              required
                              value={row.port}
                              onChange={(event) => {
                                const nextPort = event.target.value;
                                const patch: Partial<ProviderRow> = {
                                  port: nextPort,
                                };
                                if (nextPort === "587") {
                                  patch.security = "starttls";
                                } else if (nextPort === "465") {
                                  patch.security = "tls";
                                }
                                updateProvider(row.key, patch);
                              }}
                            />
                          </label>
                          <label>
                            Security
                            <select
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
                          </label>
                          <label className="span-2">
                            Username
                            <input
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
                          </label>
                        </div>
                      )}

                      {row.type === "custom" && (
                        <label>
                          HTTPS endpoint
                          <input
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
                        </label>
                      )}

                      {row.type !== "cloudflare" && (
                        <label>
                          <span>
                            {row.type === "smtp"
                              ? "SMTP password"
                              : row.type === "resend"
                                ? "Resend API key"
                                : "Bearer token"}
                            {canKeepSecret(row) && (
                              <span className="saved-pill">Saved</span>
                            )}
                            {row.hasSecret && !canKeepSecret(row) && (
                                <span className="saved-pill">Re-enter credential</span>
                              )}
                          </span>
                          <div className="secret-input-row">
                            <input
                              type={row.showSecret ? "text" : "password"}
                              autoComplete="new-password"
                              required={requiresSecret(row)}
                              placeholder={
                                requiresSecret(row)
                                  ? "Enter credential for this provider"
                                  : "Leave blank to keep saved credential"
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
                                row.showSecret ? "Hide secret" : "Show secret"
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
                        </label>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="settings-section">
              <div className="settings-section-head">
                <div>
                  <h3>Sender routes</h3>
                  <p>
                    Exact addresses override <code>*@domain</code>. Subdomains
                    need separate entries.
                  </p>
                </div>
                <button
                  type="button"
                  className="button"
                  onClick={addRoute}
                  disabled={providerOptions.length === 0}
                >
                  <Icon name="plus" size={15} /> Add route
                </button>
              </div>
              {routes.length === 0 ? (
                <p className="settings-empty">No sender routes configured.</p>
              ) : (
                <div className="settings-list">
                  {routes.map((row) => (
                    <div className="route-row" key={row.key}>
                      <input
                        type="text"
                        required
                        aria-label="Sender address or wildcard domain"
                        autoCapitalize="none"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="*@example.com or admin@example.com"
                        value={row.pattern}
                        onChange={(event) =>
                          updateRoute(row.key, { pattern: event.target.value })
                        }
                      />
                      <select
                        required
                        aria-label="Target provider"
                        value={row.provider}
                        onChange={(event) =>
                          updateRoute(row.key, { provider: event.target.value })
                        }
                      >
                        <option value="" disabled>
                          Select provider
                        </option>
                        {providerOptions.map((provider) => (
                          <option key={provider.key} value={provider.key}>
                            {provider.name.trim()}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="icon-button delete-button"
                        aria-label={`Remove route ${row.pattern}`}
                        title="Remove route"
                        onClick={() => removeRoute(row.key)}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </fieldset>

          {formError && (
            <div className="inline-error" role="alert">
              <Icon name="info" size={16} />
              <span>{formError}</span>
              {conflict && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setSavedNotice("");
                    setReloadVersion((version) => version + 1);
                  }}
                >
                  Reload settings (discard edits)
                </button>
              )}
            </div>
          )}

          <div className="modal-actions">
            <button
              type="button"
              className="button"
              onClick={onClose}
              disabled={saving}
            >
              Close
            </button>
            <button className="button primary" disabled={saving || conflict}>
              {saving ? "Saving…" : "Save settings"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
