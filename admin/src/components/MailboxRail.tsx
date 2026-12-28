import { memo, useMemo, useState, type FormEvent } from "react";
import { useAppActions, useEmailList, useMailboxes } from "../context";
import { useI18n } from "../i18n";
import type { AdminTab, MailScope } from "../types";
import {
  generateRandomLocalPart,
  isValidBareEmail,
  isValidLocalPart,
  splitEmail,
} from "../utils";
import CopyButton from "./CopyButton";
import Icon from "./Icon";
import "./MailboxRail.css";

const MailboxRail = memo(function MailboxRail({
  scope,
  drawerOpen,
  inferredDomain,
  onSelectScope,
  onCloseDrawer,
  onOpenAdmin,
}: {
  scope: MailScope;
  drawerOpen: boolean;
  inferredDomain: string;
  onSelectScope: (next: MailScope) => void;
  onCloseDrawer: () => void;
  onOpenAdmin: (tab: AdminTab) => void;
}) {
  const { savedMailboxes, discoveredAddresses, autoRefresh } = useMailboxes();
  const { addMailbox, removeMailbox, setAutoRefresh } = useAppActions();
  const { t } = useI18n();

  const [adding, setAdding] = useState(false);
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [formError, setFormError] = useState("");

  const suggestions = useMemo(() => {
    const savedSet = new Set(savedMailboxes.map((item) => item.address));
    return discoveredAddresses
      .filter((addr) => !savedSet.has(addr))
      .slice(0, 3);
  }, [savedMailboxes, discoveredAddresses]);

  const resetForm = () => {
    setInput("");
    setLabel("");
    setFormError("");
    setAdding(false);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError("");
    const raw = input.trim().toLowerCase();
    if (!raw) {
      setFormError(t.rail.enterNameError);
      return;
    }
    let resolved = raw;
    if (!raw.includes("@")) {
      if (!inferredDomain) {
        setFormError(t.rail.enterFullError);
        return;
      }
      if (!isValidLocalPart(raw)) {
        setFormError(t.rail.invalidLocalError);
        return;
      }
      resolved = `${raw}@${inferredDomain}`;
    } else if (!isValidBareEmail(raw)) {
      setFormError(t.rail.invalidEmailError);
      return;
    }
    const result = addMailbox(resolved, label);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    resetForm();
    onSelectScope({
      kind: "mailbox",
      address: result.mailbox.address,
      subview: "inbox",
    });
  };

  const handleRandom = () => {
    setFormError("");
    const local = generateRandomLocalPart();
    setInput(inferredDomain ? local : "");
    if (!inferredDomain) {
      setFormError(t.rail.setDomainRandomError);
    }
  };

  const handleRemove = (id: string, address: string) => {
    removeMailbox(id);
    if (scope.kind === "mailbox" && scope.address === address) {
      onSelectScope({ kind: "all" });
    }
  };

  const previewAddress =
    input.trim() && !input.includes("@") && inferredDomain
      ? `${input.trim().toLowerCase()}@${inferredDomain}`
      : "";

  return (
    <aside
      className="mailbox-rail"
      aria-label={t.rail.navigationLabel}
      aria-hidden={
        !drawerOpen &&
        typeof window !== "undefined" &&
        window.matchMedia("(max-width: 959px)").matches
          ? true
          : undefined
      }
    >
      <div className="rail-drawer-header">
        <span>{t.rail.mailboxes}</span>
        <button
          type="button"
          className="icon-button"
          onClick={onCloseDrawer}
          aria-label={t.common.close}
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      <div className="rail-scroll">
        <nav className="rail-group" aria-label={t.rail.foldersLabel}>
          <button
            type="button"
            className={`rail-nav-btn${scope.kind === "all" ? " active" : ""}`}
            aria-current={scope.kind === "all" ? "page" : undefined}
            onClick={() => onSelectScope({ kind: "all" })}
          >
            <Icon name="inbox" size={16} />
            <span>{t.rail.allMail}</span>
          </button>
          <button
            type="button"
            className={`rail-nav-btn${scope.kind === "unread" ? " active" : ""}`}
            aria-current={scope.kind === "unread" ? "page" : undefined}
            onClick={() => onSelectScope({ kind: "unread" })}
          >
            <Icon name="unread" size={16} />
            <span>{t.rail.unread}</span>
          </button>
          <button
            type="button"
            className={`rail-nav-btn${scope.kind === "sent" ? " active" : ""}`}
            aria-current={scope.kind === "sent" ? "page" : undefined}
            onClick={() => onSelectScope({ kind: "sent" })}
          >
            <Icon name="send" size={16} />
            <span>{t.rail.sent}</span>
          </button>
        </nav>

        <div className="rail-divider" role="separator" />

        <section className="rail-group" aria-label={t.rail.mailboxes}>
          <div className="rail-section-header">
            <h2>{t.rail.mailboxes}</h2>
            <button
              type="button"
              className="rail-add-btn"
              onClick={() => {
                setFormError("");
                setAdding((prev) => !prev);
              }}
              aria-expanded={adding}
            >
              <Icon name={adding ? "close" : "plus"} size={14} />
              <span>{adding ? t.rail.close : t.rail.add}</span>
            </button>
          </div>

          {adding && (
            <form className="rail-add-form" onSubmit={handleSubmit}>
              <div className="rail-input-row">
                <input
                  type="text"
                  autoFocus
                  autoCapitalize="none"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={t.rail.mailboxNameAria}
                  placeholder={
                    inferredDomain
                      ? t.rail.aliasPlaceholder
                      : t.rail.fullEmailPlaceholder
                  }
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    setFormError("");
                  }}
                />
                <button
                  type="button"
                  className="icon-button"
                  onClick={handleRandom}
                  title={t.rail.randomAlias}
                  aria-label={t.rail.randomAlias}
                >
                  <Icon name="shuffle" size={14} />
                </button>
              </div>
              {previewAddress && (
                <p className="rail-add-hint" title={previewAddress}>
                  {previewAddress}
                </p>
              )}
              {!inferredDomain && !previewAddress && (
                <p className="rail-add-hint">{t.rail.enterFullHint}</p>
              )}
              <input
                type="text"
                aria-label={t.rail.labelAria}
                placeholder={t.rail.labelPlaceholder}
                maxLength={64}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
              {formError && (
                <p className="rail-add-error" role="alert">
                  {formError}
                </p>
              )}
              <div className="rail-add-actions">
                <button
                  type="button"
                  className="button ghost compact"
                  onClick={resetForm}
                >
                  {t.common.cancel}
                </button>
                <button type="submit" className="button primary compact">
                  {t.rail.add}
                </button>
              </div>
            </form>
          )}

          {savedMailboxes.length === 0 ? (
            <div className="rail-empty">
              <p>{t.rail.emptyPrompt}</p>
              {suggestions.length > 0 && (
                <div className="rail-suggestions">
                  {suggestions.map((addr) => {
                    const { local } = splitEmail(addr);
                    return (
                      <button
                        key={addr}
                        type="button"
                        className="rail-suggestion-btn"
                        title={addr}
                        onClick={() => {
                          const res = addMailbox(addr);
                          if (res.ok) {
                            onSelectScope({
                              kind: "mailbox",
                              address: res.mailbox.address,
                              subview: "inbox",
                            });
                          }
                        }}
                      >
                        <Icon name="plus" size={13} />
                        <span className="truncate">
                          {t.rail.pinPrefix(local)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <ul className="mailbox-list">
              {savedMailboxes.map((mailbox) => {
                const { local, domain } = splitEmail(mailbox.address);
                const isActive =
                  scope.kind === "mailbox" && scope.address === mailbox.address;
                return (
                  <li
                    key={mailbox.id}
                    className={`mailbox-row${isActive ? " active" : ""}`}
                  >
                    <button
                      type="button"
                      className="mailbox-select-btn"
                      aria-current={isActive ? "page" : undefined}
                      onClick={() =>
                        onSelectScope({
                          kind: "mailbox",
                          address: mailbox.address,
                          subview: "inbox",
                        })
                      }
                    >
                      <span className="mailbox-primary">
                        {mailbox.label || local}
                      </span>
                      <span className="mailbox-secondary" title={mailbox.address}>
                        {mailbox.label ? mailbox.address : `@${domain}`}
                      </span>
                    </button>
                    <div className="mailbox-row-actions">
                      <CopyButton
                        value={mailbox.address}
                        label={t.rail.copyAddress(mailbox.address)}
                      />
                      <button
                        type="button"
                        className="icon-button danger-hover"
                        aria-label={t.rail.removeFromSidebar(mailbox.address)}
                        title={t.rail.removeTitle}
                        onClick={() => handleRemove(mailbox.id, mailbox.address)}
                      >
                        <Icon name="close" size={13} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <div className="rail-footer">
        <button
          type="button"
          className="switch-control"
          role="switch"
          aria-checked={autoRefresh}
          aria-label={t.rail.autoRefreshAria}
          onClick={() => setAutoRefresh(!autoRefresh)}
        >
          <span className="switch-track" aria-hidden="true">
            <span />
          </span>
          <span>{t.rail.autoRefresh}</span>
        </button>
        <div className="rail-meta-row">
          <LastUpdatedText />
          <button
            type="button"
            className="rail-manage-link"
            onClick={() => {
              onCloseDrawer();
              onOpenAdmin("mailboxes");
            }}
          >
            {t.rail.manage}
          </button>
        </div>
      </div>
    </aside>
  );
});

export default MailboxRail;

function LastUpdatedText() {
  const { lastUpdated } = useEmailList();
  const { locale, t } = useI18n();
  const timeTag = locale === "zh" ? "zh-CN" : "en-US";

  return (
    <span className="tabular">
      {lastUpdated
        ? t.rail.updatedAt(
            lastUpdated.toLocaleTimeString(timeTag, {
              hour: "2-digit",
              minute: "2-digit",
            }),
          )
        : t.rail.connecting}
    </span>
  );
}
