import { useEffect, useMemo, useState, type RefObject } from "react";
import { sentPage } from "../api";
import { useAppContext } from "../context";
import { useI18n } from "../i18n";
import type { MailConfig, MailScope, SentItem, SentPage } from "../types";
import {
  formatParsedDate,
  isValidBareEmail,
  senderColor,
  senderMatchesConfig,
  senderName,
  splitEmail,
} from "../utils";
import CopyButton from "./CopyButton";
import Icon from "./Icon";
import "./MessageListPane.css";

export default function MessageListPane({
  scope,
  listRef,
  config,
  selectedSentId,
  sentRefreshKey,
  sentAcceptedNotice,
  onDismissSentNotice,
  onScopeChange,
  onOpenEmail,
  onOpenSent,
  onCompose,
}: {
  scope: MailScope;
  listRef: RefObject<HTMLDivElement | null>;
  config: MailConfig | null;
  selectedSentId: string | null;
  sentRefreshKey: number;
  sentAcceptedNotice: boolean;
  onDismissSentNotice: () => void;
  onScopeChange: (next: MailScope) => void;
  onOpenEmail: (id: string) => void;
  onOpenSent: (item: SentItem) => void;
  onCompose?: (defaultFrom?: string) => void;
}) {
  const {
    apiBaseUrl,
    apiSecret,
    emails,
    isLoadingList,
    totalEmails,
    totalEmailsEstimated,
    currentPage,
    pageSize,
    hasMore,
    filterAddress,
    filterToAddress,
    filterUnreadOnly,
    selectedEmailId,
    nextPage,
    prevPage,
    setFilters,
    error,
    refreshList,
    savedMailboxes,
    addMailbox,
  } = useAppContext();
  const { locale, t } = useI18n();

  const [quickFilterResetKey, setQuickFilterResetKey] = useState(0);
  const [sentFromFilter, setSentFromFilter] = useState("");
  const [localSentRefresh, setLocalSentRefresh] = useState(0);

  const isSentMode =
    scope.kind === "sent" ||
    (scope.kind === "mailbox" && scope.subview === "sent");
  const activeMailbox =
    scope.kind === "mailbox"
      ? savedMailboxes.find((m) => m.address === scope.address)
      : undefined;
  const effectiveSentFrom =
    scope.kind === "mailbox" ? scope.address : sentFromFilter;

  const sentFilterKey = isSentMode ? `sent:${effectiveSentFrom}` : "inbox";
  const [sentPaging, setSentPaging] = useState<{
    key: string;
    cursors: Array<string | null>;
    pageIndex: number;
  }>({ key: sentFilterKey, cursors: [null], pageIndex: 0 });
  const sentCursors =
    sentPaging.key === sentFilterKey ? sentPaging.cursors : [null];
  const sentPageIndex =
    sentPaging.key === sentFilterKey ? sentPaging.pageIndex : 0;
  const [sentResult, setSentResult] = useState<SentPage | null>(null);
  const [sentError, setSentError] = useState("");
  const [sentLoadedKey, setSentLoadedKey] = useState("");

  const sentCursor = sentCursors[sentPageIndex] ?? null;
  const sentRequestKey = `${effectiveSentFrom}:${sentPageIndex}:${sentCursor ?? ""}:${sentRefreshKey}:${localSentRefresh}`;

  useEffect(() => {
    if (!isSentMode) return;
    const controller = new AbortController();
    sentPage(
      apiBaseUrl,
      apiSecret,
      sentCursor,
      controller.signal,
      sentPageIndex + 1,
      effectiveSentFrom || undefined,
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        setSentResult(data);
        setSentLoadedKey(sentRequestKey);
        setSentError("");
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setSentError(
          err instanceof Error ? err.message : t.errors.sentLoadFailed,
        );
      });
    return () => controller.abort();
  }, [
    isSentMode,
    apiBaseUrl,
    apiSecret,
    sentCursor,
    sentPageIndex,
    effectiveSentFrom,
    sentRequestKey,
    t.errors.sentLoadFailed,
  ]);

  const isLoadingSent =
    isSentMode && sentLoadedKey !== sentRequestKey && !sentError;

  const title =
    scope.kind === "mailbox"
      ? activeMailbox?.label || splitEmail(scope.address).local
      : scope.kind === "sent"
        ? t.list.sent
        : scope.kind === "unread"
          ? t.list.unread
          : t.list.allMail;

  const canComposeMailbox =
    !!config &&
    scope.kind === "mailbox" &&
    senderMatchesConfig(config.senders, scope.address);

  const countPrefix = totalEmailsEstimated ? "≈" : "";
  const startIndex = (currentPage - 1) * pageSize;
  const displayedTotal = Math.max(totalEmails, startIndex + emails.length);
  const basePages = Math.max(1, Math.ceil(displayedTotal / pageSize));
  const pages = hasMore
    ? Math.max(basePages, currentPage + 1)
    : Math.max(currentPage, basePages);

  const activeQuickFilter =
    scope.kind === "all" || scope.kind === "unread"
      ? filterToAddress || filterAddress
      : "";
  const canPinActiveFilter =
    !!activeQuickFilter &&
    isValidBareEmail(activeQuickFilter) &&
    !savedMailboxes.some(
      (item) => item.address === activeQuickFilter.toLowerCase(),
    );

  const handleQuickFilterSubmit = (trimmed: string) => {
    if (!trimmed) {
      setFilters({ address: "", toAddress: "" });
      return;
    }
    setFilters({ address: "", toAddress: trimmed });
  };

  const clearQuickFilter = () => {
    setFilters({ address: "", toAddress: "" });
  };

  const resetQuickFilter = () => {
    setQuickFilterResetKey((k) => k + 1);
    setFilters({ address: "", toAddress: "" });
  };

  const formattedSentItems = useMemo(() => {
    const items = sentResult?.items;
    if (!items || items.length === 0) return [];
    const todayKey = new Date().toDateString();
    return items.map((item) => {
      const date = new Date(item.createdAt);
      const formatted = formatParsedDate(
        date,
        locale,
        todayKey,
        t.common.unknownDate,
      );
      return {
        item,
        fullDate: formatted.full,
        shortDate: formatted.short,
      };
    });
  }, [sentResult?.items, locale, t.common.unknownDate]);

  const formattedEmails = useMemo(() => {
    if (emails.length === 0) return [];
    const todayKey = new Date().toDateString();
    let prevDateKey: string | null = null;
    return emails.map((email) => {
      const date = new Date(email.receivedAt);
      const dateKey = date.toDateString();
      const showDivider = prevDateKey === null || prevDateKey !== dateKey;
      prevDateKey = dateKey;
      const formatted = formatParsedDate(
        date,
        locale,
        todayKey,
        t.common.unknownDate,
        showDivider ? t.common.today : undefined,
      );
      const name = senderName(email.sender, t.common.unknownSender);
      return {
        email,
        name,
        avatarInitial: name.slice(0, 1).toUpperCase(),
        avatarColor: senderColor(email.sender),
        showDivider,
        groupLabel: formatted.groupLabel,
        fullDate: formatted.full,
        shortDate: formatted.short,
      };
    });
  }, [
    emails,
    locale,
    t.common.today,
    t.common.unknownDate,
    t.common.unknownSender,
  ]);

  return (
    <section className="message-list-pane" aria-label={t.list.regionLabel}>
      <div className="list-header">
        <div className="list-header-top">
          <div className="list-title-group">
            <h1>{title}</h1>
            {!isSentMode && (
              <span
                className="list-count tabular"
                title={
                  totalEmailsEstimated
                    ? t.list.estimatedCountTitle
                    : t.list.totalCountTitle
                }
              >
                {countPrefix}
                {totalEmails.toLocaleString()}
              </span>
            )}
          </div>
          <div className="list-header-actions">
            {canComposeMailbox && onCompose && (
              <button
                type="button"
                className="icon-button"
                onClick={() =>
                  scope.kind === "mailbox" && onCompose(scope.address)
                }
                aria-label={t.list.composeFrom(scope.address)}
                title={t.list.composeTitle}
              >
                <Icon name="compose" size={16} />
              </button>
            )}
            <button
              type="button"
              className="icon-button"
              onClick={() => {
                if (isSentMode) {
                  setSentError("");
                  setLocalSentRefresh((v) => v + 1);
                } else {
                  refreshList();
                }
              }}
              disabled={isSentMode ? isLoadingSent : isLoadingList}
              aria-label={t.list.refreshAria}
              title={t.common.refresh}
            >
              <Icon
                name="refresh"
                size={16}
                className={
                  (isSentMode ? isLoadingSent : isLoadingList) ? "spin" : ""
                }
              />
            </button>
          </div>
        </div>

        {scope.kind === "mailbox" && (
          <div className="mailbox-address-bar">
            <span className="mono" title={scope.address}>
              {scope.address}
            </span>
            <CopyButton
              value={scope.address}
              label={t.list.copyMailboxAddress}
            />
          </div>
        )}

        <div className="list-controls">
          {scope.kind === "mailbox" ? (
            <div
              className="segmented-control"
              role="group"
              aria-label={t.list.mailboxViewLabel}
            >
              {(["inbox", "unread", "sent"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  className={scope.subview === tab ? "active" : ""}
                  aria-pressed={scope.subview === tab}
                  onClick={() => onScopeChange({ ...scope, subview: tab })}
                >
                  {tab === "inbox"
                    ? t.list.inboxTab
                    : tab === "unread"
                      ? t.list.unreadTab
                      : t.list.sentTab}
                </button>
              ))}
            </div>
          ) : scope.kind === "sent" ? (
            <>
              {sentAcceptedNotice && (
                <div className="inline-banner success" role="status">
                  <Icon name="checkCircle" size={15} />
                  <span>{t.list.sentAcceptedBanner}</span>
                  <button
                    type="button"
                    className="icon-button"
                    onClick={onDismissSentNotice}
                    aria-label={t.list.dismissNotice}
                  >
                    <Icon name="close" size={14} />
                  </button>
                </div>
              )}
              {savedMailboxes.length > 0 && (
                <label className="sent-sender-filter">
                  <span>{t.list.from}</span>
                  <select
                    value={sentFromFilter}
                    onChange={(e) => setSentFromFilter(e.target.value)}
                  >
                    <option value="">{t.list.allSenders}</option>
                    {savedMailboxes.map((mb) => (
                      <option key={mb.id} value={mb.address}>
                        {mb.label ? `${mb.label} (${mb.address})` : mb.address}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          ) : (
            <>
              <div
                className="segmented-control"
                role="group"
                aria-label={t.list.readStatusLabel}
              >
                <button
                  type="button"
                  className={!filterUnreadOnly ? "active" : ""}
                  aria-pressed={!filterUnreadOnly}
                  onClick={() => onScopeChange({ kind: "all" })}
                >
                  {t.list.allTab}
                </button>
                <button
                  type="button"
                  className={filterUnreadOnly ? "active" : ""}
                  aria-pressed={filterUnreadOnly}
                  onClick={() => onScopeChange({ kind: "unread" })}
                >
                  {t.list.unreadTab}
                </button>
              </div>
              <QuickFilterForm
                key={quickFilterResetKey}
                activeQuickFilter={activeQuickFilter}
                filterAria={t.list.filterAria}
                filterPlaceholder={t.list.filterPlaceholder}
                clearFilterAria={t.list.clearFilter}
                filterButtonLabel={t.list.filterButton}
                onSubmit={handleQuickFilterSubmit}
                onClear={clearQuickFilter}
              />
              {activeQuickFilter && (
                <div className="active-filter-row">
                  <span className="truncate" title={activeQuickFilter}>
                    {activeQuickFilter}
                  </span>
                  <div className="active-filter-actions">
                    {canPinActiveFilter && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          const res = addMailbox(activeQuickFilter);
                          if (res.ok) {
                            setQuickFilterResetKey((k) => k + 1);
                            onScopeChange({
                              kind: "mailbox",
                              address: res.mailbox.address,
                              subview: filterUnreadOnly ? "unread" : "inbox",
                            });
                          }
                        }}
                      >
                        <Icon name="pin" size={13} />
                        {t.list.pin}
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={t.list.removeFilter}
                      onClick={resetQuickFilter}
                    >
                      <Icon name="close" size={13} />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div
        className="list-scroll"
        ref={listRef}
        aria-busy={isSentMode ? isLoadingSent : isLoadingList}
      >
        {isSentMode ? (
          sentError ? (
            <div className="list-empty">
              <span className="list-empty-icon">
                <Icon name="alert" size={20} />
              </span>
              <h2>{t.list.sentErrorTitle}</h2>
              <p>{sentError}</p>
              <button
                type="button"
                className="button"
                onClick={() => {
                  setSentError("");
                  setLocalSentRefresh((v) => v + 1);
                }}
              >
                {t.common.retry}
              </button>
            </div>
          ) : isLoadingSent || !sentResult ? (
            <ListSkeleton label={t.list.loadingAria} />
          ) : sentResult.items.length === 0 ? (
            <div className="list-empty">
              <span className="list-empty-icon">
                <Icon name="send" size={20} />
              </span>
              <h2>{t.list.sentEmptyTitle}</h2>
              <p>
                {effectiveSentFrom
                  ? t.list.sentEmptyFrom(effectiveSentFrom)
                  : t.list.sentEmptyAll}
              </p>
            </div>
          ) : (
            <ul>
              {formattedSentItems.map(({ item, fullDate, shortDate }) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`sent-row-btn${selectedSentId === item.id ? " selected" : ""}`}
                    aria-current={selectedSentId === item.id ? "true" : undefined}
                    onClick={() => onOpenSent(item)}
                  >
                    <span className="sent-row-top">
                      <span className="sent-recipient truncate">
                        {item.to.join(", ")}
                      </span>
                      <time
                        className="email-time tabular"
                        dateTime={item.createdAt}
                        title={fullDate}
                      >
                        {shortDate}
                      </time>
                    </span>
                    <span className="sent-subject truncate">
                      {item.subject || t.common.noSubject}
                    </span>
                    <span className="sent-row-meta">
                      <span className="truncate">
                        {t.list.fromSender(item.sender)}
                      </span>
                      <span className={`sent-status-text ${item.status}`}>
                        {t.list.sentStatus[item.status]}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : isLoadingList && emails.length === 0 ? (
          <ListSkeleton label={t.list.loadingAria} />
        ) : emails.length === 0 ? (
          <div className="list-empty">
            <span className="list-empty-icon">
              <Icon
                name={error ? "alert" : filterUnreadOnly ? "unread" : "inbox"}
                size={20}
              />
            </span>
            <h2>
              {error
                ? t.list.errorTitle
                : scope.kind === "mailbox"
                  ? t.list.mailboxEmptyTitle
                  : filterUnreadOnly || activeQuickFilter
                    ? t.list.filteredEmptyTitle
                    : t.list.emptyTitle}
            </h2>
            <p>
              {error
                ? t.list.errorDesc
                : scope.kind === "mailbox"
                  ? t.list.mailboxEmptyDesc(scope.address)
                  : filterUnreadOnly || activeQuickFilter
                    ? t.list.filteredEmptyDesc
                    : t.list.emptyDesc}
            </p>
            {error ? (
              <button type="button" className="button" onClick={refreshList}>
                {t.common.retry}
              </button>
            ) : (
              (activeQuickFilter ||
                (scope.kind !== "mailbox" && filterUnreadOnly)) && (
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    setQuickFilterResetKey((k) => k + 1);
                    onScopeChange({ kind: "all" });
                  }}
                >
                  {t.list.clearFilters}
                </button>
              )
            )}
          </div>
        ) : (
          <ul>
            {formattedEmails.map(
              ({
                email,
                name,
                avatarInitial,
                avatarColor,
                showDivider,
                groupLabel,
                fullDate,
                shortDate,
              }) => (
                <li key={email.id}>
                  {showDivider && (
                    <div className="date-group-label">{groupLabel}</div>
                  )}
                  <button
                    type="button"
                    className={`email-row${!email.isRead ? " unread" : ""}${selectedEmailId === email.id ? " selected" : ""}`}
                    aria-current={
                      selectedEmailId === email.id ? "true" : undefined
                    }
                    onClick={() => onOpenEmail(email.id)}
                  >
                    <span
                      className={`sender-avatar ${avatarColor}`}
                      aria-hidden="true"
                    >
                      {avatarInitial}
                    </span>
                    <span className="email-row-body">
                      <span className="email-row-top">
                        <span className="email-sender truncate">{name}</span>
                        <time
                          className="email-time tabular"
                          dateTime={email.receivedAt}
                          title={fullDate}
                        >
                          {shortDate}
                        </time>
                      </span>
                      <span className="email-subject truncate">
                        {email.subject || t.common.noSubject}
                      </span>
                      <span className="email-row-meta">
                        <span className="truncate">
                          {email.toAddress || email.address}
                        </span>
                        {email.verificationCode && (
                          <span
                            className="email-code-preview mono"
                            title={t.list.codeTitle}
                          >
                            <Icon name="key" size={12} />
                            {email.verificationCode}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              ),
            )}
          </ul>
        )}
      </div>

      <div className="list-pagination">
        {isSentMode ? (
          <>
            <span className="tabular">
              {isLoadingSent
                ? t.list.loading
                : sentResult
                  ? t.list.shownCount(sentResult.items.length)
                  : ""}
            </span>
            <div className="pagination-controls">
              <button
                type="button"
                className="icon-button"
                aria-label={t.list.prevSentPage}
                disabled={sentPageIndex === 0 || !!sentError || isLoadingSent}
                onClick={() => {
                  setSentPaging({
                    key: sentFilterKey,
                    cursors: sentCursors,
                    pageIndex: Math.max(0, sentPageIndex - 1),
                  });
                  listRef.current?.scrollTo(0, 0);
                }}
              >
                <Icon
                  name="chevron"
                  size={15}
                  style={{ transform: "rotate(180deg)" }}
                />
              </button>
              <span className="pagination-page tabular">
                {t.list.pageNumber(sentPageIndex + 1)}
              </span>
              <button
                type="button"
                className="icon-button"
                aria-label={t.list.nextSentPage}
                disabled={!sentResult?.hasMore || !!sentError || isLoadingSent}
                onClick={() => {
                  if (!sentResult?.hasMore) return;
                  const next = sentResult.nextCursor ?? null;
                  setSentPaging({
                    key: sentFilterKey,
                    cursors: [...sentCursors.slice(0, sentPageIndex + 1), next],
                    pageIndex: sentPageIndex + 1,
                  });
                  listRef.current?.scrollTo(0, 0);
                }}
              >
                <Icon name="chevron" size={15} />
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="tabular">
              {isLoadingList
                ? t.list.updating
                : emails.length
                  ? t.list.rangeOf(
                      startIndex + 1,
                      startIndex + emails.length,
                      `${countPrefix}${displayedTotal.toLocaleString()}`,
                    )
                  : t.list.zeroMessages}
            </span>
            <div className="pagination-controls">
              <button
                type="button"
                className="icon-button"
                aria-label={t.list.prevPage}
                disabled={currentPage <= 1 || isLoadingList}
                onClick={() => {
                  prevPage();
                  listRef.current?.scrollTo(0, 0);
                }}
              >
                <Icon
                  name="chevron"
                  size={15}
                  style={{ transform: "rotate(180deg)" }}
                />
              </button>
              <span className="pagination-page tabular">
                {t.list.pageOf(currentPage, `${countPrefix}${pages}`)}
              </span>
              <button
                type="button"
                className="icon-button"
                aria-label={t.list.nextPage}
                disabled={!hasMore || isLoadingList}
                onClick={() => {
                  nextPage();
                  listRef.current?.scrollTo(0, 0);
                }}
              >
                <Icon name="chevron" size={15} />
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function QuickFilterForm({
  activeQuickFilter,
  filterAria,
  filterPlaceholder,
  clearFilterAria,
  filterButtonLabel,
  onSubmit,
  onClear,
}: {
  activeQuickFilter: string;
  filterAria: string;
  filterPlaceholder: string;
  clearFilterAria: string;
  filterButtonLabel: string;
  onSubmit: (trimmed: string) => void;
  onClear: () => void;
}) {
  const [quickInput, setQuickInput] = useState("");

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    onSubmit(quickInput.trim());
  };

  const handleClear = () => {
    setQuickInput("");
    onClear();
  };

  return (
    <form className="quick-filter-form" onSubmit={handleSubmit}>
      <div className="quick-filter-input">
        <Icon name="filter" size={14} />
        <input
          type="text"
          inputMode="email"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          aria-label={filterAria}
          placeholder={filterPlaceholder}
          value={quickInput}
          onChange={(e) => setQuickInput(e.target.value)}
        />
        {(quickInput || activeQuickFilter) && (
          <button
            type="button"
            className="icon-button"
            aria-label={clearFilterAria}
            onClick={handleClear}
          >
            <Icon name="close" size={13} />
          </button>
        )}
      </div>
      <button type="submit" className="button compact">
        {filterButtonLabel}
      </button>
    </form>
  );
}

function ListSkeleton({ label }: { label: string }) {
  return (
    <div className="list-skeleton" role="status" aria-label={label}>
      {Array.from({ length: 6 }, (_, index) => (
        <div className="skeleton-row" key={index}>
          <div className="skeleton skeleton-avatar" />
          <div className="skeleton-lines">
            <div className="skeleton line" />
            <div className="skeleton line long" />
            <div className="skeleton line short" />
          </div>
        </div>
      ))}
    </div>
  );
}
