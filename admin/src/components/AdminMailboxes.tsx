import { useMemo, useState, type FormEvent } from "react";
import { useAppActions, useMailboxes } from "../context";
import { useI18n } from "../i18n";
import {
  generateRandomLocalPart,
  isValidBareEmail,
  isValidLocalPart,
  normalizeDomain,
  splitEmail,
} from "../utils";
import CopyButton from "./CopyButton";
import Icon from "./Icon";

export default function AdminMailboxes({
  availableDomains,
  inferredDomain,
  onOpenMailbox,
}: {
  availableDomains: string[];
  inferredDomain: string;
  onOpenMailbox: (address: string) => void;
}) {
  const { savedMailboxes, defaultDomain, discoveredAddresses } = useMailboxes();
  const { addMailbox, updateMailbox, removeMailbox, setDefaultDomain } =
    useAppActions();
  const { t } = useI18n();

  const [domainInput, setDomainInput] = useState(defaultDomain);
  const [domainNotice, setDomainNotice] = useState("");
  const [domainError, setDomainError] = useState("");

  const [addrInput, setAddrInput] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const [addError, setAddError] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editError, setEditError] = useState("");

  const unpinnedDiscovered = useMemo(() => {
    const savedSet = new Set(savedMailboxes.map((mb) => mb.address));
    return discoveredAddresses.filter((addr) => !savedSet.has(addr));
  }, [savedMailboxes, discoveredAddresses]);

  const handleDomainSubmit = (event: FormEvent) => {
    event.preventDefault();
    setDomainNotice("");
    setDomainError("");
    const trimmed = domainInput.trim();
    if (!trimmed) {
      setDefaultDomain("");
      setDomainNotice(t.mailboxesAdmin.domainCleared);
      return;
    }
    const normalized = normalizeDomain(trimmed);
    if (!normalized) {
      setDomainError(t.mailboxesAdmin.domainInvalid);
      return;
    }
    setDefaultDomain(normalized);
    setDomainInput(normalized);
    setDomainNotice(t.mailboxesAdmin.domainSaved(normalized));
  };

  const handleAddSubmit = (event: FormEvent) => {
    event.preventDefault();
    setAddError("");
    const raw = addrInput.trim().toLowerCase();
    if (!raw) {
      setAddError(t.mailboxesAdmin.errEmptyAddr);
      return;
    }
    let resolved = raw;
    if (!raw.includes("@")) {
      if (!inferredDomain) {
        setAddError(t.mailboxesAdmin.errNeedDomain);
        return;
      }
      if (!isValidLocalPart(raw)) {
        setAddError(t.mailboxesAdmin.errInvalidLocal);
        return;
      }
      resolved = `${raw}@${inferredDomain}`;
    } else if (!isValidBareEmail(raw)) {
      setAddError(t.mailboxesAdmin.errInvalidEmail);
      return;
    }
    const result = addMailbox(resolved, labelInput);
    if (!result.ok) {
      setAddError(result.error);
      return;
    }
    setAddrInput("");
    setLabelInput("");
  };

  const handleRandom = () => {
    setAddError("");
    const local = generateRandomLocalPart();
    if (inferredDomain) {
      setAddrInput(`${local}@${inferredDomain}`);
    } else {
      setAddError(t.mailboxesAdmin.errNeedDomainRandom);
    }
  };

  const saveEdit = (id: string) => {
    setEditError("");
    const result = updateMailbox(id, { label: editLabel });
    if (!result.ok) {
      setEditError(result.error);
      return;
    }
    setEditingId(null);
  };

  return (
    <div className="admin-page">
      <header className="admin-page-header">
        <div>
          <h1>{t.mailboxesAdmin.title}</h1>
          <p>{t.mailboxesAdmin.description}</p>
        </div>
      </header>

      <section className="admin-section">
        <div className="admin-section-head">
          <div>
            <h2>{t.mailboxesAdmin.defaultDomainTitle}</h2>
            <p>
              {t.mailboxesAdmin.defaultDomainDescPrefix}
              <code>shop</code>
              {t.mailboxesAdmin.defaultDomainDescMiddle}
              <code>@domain.com</code>
              {t.mailboxesAdmin.defaultDomainDescSuffix}
            </p>
          </div>
        </div>

        <form className="domain-row" onSubmit={handleDomainSubmit}>
          <div className="admin-field">
            <label htmlFor="default-domain-input">
              {t.mailboxesAdmin.domainLabel}
            </label>
            <input
              id="default-domain-input"
              type="text"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              placeholder={inferredDomain || "example.com"}
              value={domainInput}
              onChange={(e) => {
                setDomainInput(e.target.value);
                setDomainNotice("");
                setDomainError("");
              }}
            />
          </div>
          <button type="submit" className="button primary">
            {t.mailboxesAdmin.saveDomain}
          </button>
          {defaultDomain && (
            <button
              type="button"
              className="button"
              onClick={() => {
                setDefaultDomain("");
                setDomainInput("");
                setDomainNotice(t.mailboxesAdmin.domainCleared);
              }}
            >
              {t.common.clear}
            </button>
          )}
        </form>

        {availableDomains.some((d) => d !== defaultDomain) && (
          <div className="domain-quick-picks">
            <span>{t.mailboxesAdmin.detected}</span>
            {availableDomains
              .filter((d) => d !== defaultDomain)
              .map((domain) => (
                <button
                  key={domain}
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setDefaultDomain(domain);
                    setDomainInput(domain);
                    setDomainError("");
                    setDomainNotice(t.mailboxesAdmin.domainSaved(domain));
                  }}
                >
                  {t.mailboxesAdmin.useDomain(domain)}
                </button>
              ))}
          </div>
        )}

        {domainError && (
          <div className="inline-banner error" role="alert">
            <Icon name="alert" size={16} />
            <span>{domainError}</span>
          </div>
        )}
        {domainNotice && (
          <div className="inline-banner success" role="status">
            <Icon name="checkCircle" size={16} />
            <span>{domainNotice}</span>
          </div>
        )}
      </section>

      <section className="admin-section">
        <div className="admin-section-head">
          <div>
            <h2>{t.mailboxesAdmin.addTitle}</h2>
            <p>{t.mailboxesAdmin.addDesc}</p>
          </div>
        </div>

        <form className="add-mailbox-grid" onSubmit={handleAddSubmit}>
          <div className="admin-field">
            <label htmlFor="admin-mb-addr">{t.mailboxesAdmin.addrLabel}</label>
            <div className="mailbox-input-with-rand">
              <input
                id="admin-mb-addr"
                type="text"
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                placeholder={
                  inferredDomain
                    ? t.mailboxesAdmin.addrPlaceholderWithDomain(inferredDomain)
                    : t.mailboxesAdmin.addrPlaceholderEmpty
                }
                value={addrInput}
                onChange={(e) => {
                  setAddrInput(e.target.value);
                  setAddError("");
                }}
              />
              <button
                type="button"
                className="icon-button"
                title={t.mailboxesAdmin.randomAddress}
                aria-label={t.mailboxesAdmin.randomAddress}
                onClick={handleRandom}
              >
                <Icon name="shuffle" size={16} />
              </button>
            </div>
          </div>

          <div className="admin-field">
            <label htmlFor="admin-mb-label">
              {t.mailboxesAdmin.displayLabel}
            </label>
            <input
              id="admin-mb-label"
              type="text"
              maxLength={64}
              placeholder={t.mailboxesAdmin.displayLabelPlaceholder}
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
            />
          </div>

          <button type="submit" className="button primary">
            <Icon name="plus" size={14} />
            {t.mailboxesAdmin.addButton}
          </button>
        </form>

        {addError && (
          <div className="inline-banner error" role="alert">
            <Icon name="alert" size={16} />
            <span>{addError}</span>
          </div>
        )}
      </section>

      <section className="admin-section">
        <div className="admin-section-head">
          <div>
            <h2>{t.mailboxesAdmin.savedTitle}</h2>
            <p className="tabular">
              {t.mailboxesAdmin.savedCount(savedMailboxes.length)}
            </p>
          </div>
        </div>

        {savedMailboxes.length === 0 ? (
          <p className="admin-empty-note">{t.mailboxesAdmin.savedEmpty}</p>
        ) : (
          <ul className="admin-table-list">
            {savedMailboxes.map((mb) => {
              const isEditing = editingId === mb.id;
              const { local } = splitEmail(mb.address);
              return (
                <li className="admin-list-row" key={mb.id}>
                  {isEditing ? (
                    <div className="inline-edit-row">
                      <input
                        type="text"
                        autoFocus
                        aria-label={t.mailboxesAdmin.editLabelAria(mb.address)}
                        placeholder={t.mailboxesAdmin.editLabelPlaceholder(local)}
                        maxLength={64}
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveEdit(mb.id);
                          else if (e.key === "Escape") setEditingId(null);
                        }}
                      />
                      <button
                        type="button"
                        className="button primary compact"
                        onClick={() => saveEdit(mb.id)}
                      >
                        {t.common.save}
                      </button>
                      <button
                        type="button"
                        className="button compact"
                        onClick={() => {
                          setEditingId(null);
                          setEditError("");
                        }}
                      >
                        {t.common.cancel}
                      </button>
                      {editError && (
                        <span className="rail-add-error">{editError}</span>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="admin-list-main">
                        <span className="admin-list-title">
                          {mb.label || local}
                        </span>
                        <span className="admin-list-sub mono">
                          {mb.address}
                        </span>
                      </div>
                      <div className="admin-list-actions">
                        <CopyButton
                          value={mb.address}
                          label={t.rail.copyAddress(mb.address)}
                        />
                        <button
                          type="button"
                          className="button compact"
                          onClick={() => {
                            setEditingId(mb.id);
                            setEditLabel(mb.label ?? "");
                            setEditError("");
                          }}
                        >
                          <Icon name="edit" size={13} />
                          {t.mailboxesAdmin.rename}
                        </button>
                        <button
                          type="button"
                          className="button compact"
                          onClick={() => onOpenMailbox(mb.address)}
                        >
                          {t.common.open}
                        </button>
                        <button
                          type="button"
                          className="icon-button danger-hover"
                          aria-label={t.mailboxesAdmin.removeMailboxAria(
                            mb.address,
                          )}
                          title={t.mailboxesAdmin.removeMailboxTitle}
                          onClick={() => removeMailbox(mb.id)}
                        >
                          <Icon name="trash" size={15} />
                        </button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {unpinnedDiscovered.length > 0 && (
        <section className="admin-section">
          <div className="admin-section-head">
            <div>
              <h2>{t.mailboxesAdmin.discoveredTitle}</h2>
              <p>{t.mailboxesAdmin.discoveredDesc}</p>
            </div>
          </div>
          <ul className="admin-table-list">
            {unpinnedDiscovered.map((address) => (
              <li className="admin-list-row" key={address}>
                <div className="admin-list-main">
                  <span className="admin-list-title mono">{address}</span>
                </div>
                <div className="admin-list-actions">
                  <button
                    type="button"
                    className="button compact"
                    onClick={() => addMailbox(address)}
                  >
                    <Icon name="plus" size={13} />
                    {t.mailboxesAdmin.addToSidebar}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
