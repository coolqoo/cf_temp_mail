import { useState, type RefObject } from "react";
import { useAppContext } from "../context";
import { senderName, senderColor, shortDate, fullDate } from "../utils";
import Icon from "./Icon";
import "./InboxList.css";

export default function InboxList({
  listRef,
  onOpen,
}: {
  listRef: RefObject<HTMLDivElement | null>;
  onOpen: (id: string) => void;
}) {
  const {
    emails,
    isLoadingList,
    totalEmails,
    totalEmailsEstimated,
    currentPage,
    pageSize,
    hasMore,
    filterToAddress,
    filterUnreadOnly,
    selectedEmailId,
    nextPage,
    prevPage,
    setFilters,
    error,
    refreshList,
  } = useAppContext();
  const [recipient, setRecipient] = useState(filterToAddress);
  const startIndex = (currentPage - 1) * pageSize;
  const displayedTotal = Math.max(totalEmails, startIndex + emails.length);
  const countPrefix = totalEmailsEstimated ? "≈" : "";
  const countTitle = totalEmailsEstimated ? "Estimated until you manually refresh" : "Total matching messages";
  const basePages = Math.max(1, Math.ceil(displayedTotal / pageSize));
  const pages = hasMore
    ? Math.max(basePages, currentPage + 1)
    : Math.max(currentPage, basePages);
  const clear = () => {
    setRecipient("");
    setFilters("", filterUnreadOnly);
  };
  const anyFilter = !!filterToAddress || filterUnreadOnly;
  return (
    <section className="mail-list-panel" aria-label="Inbox messages">
      <div className="list-panel-header">
        <div className="list-title">
          <h2>{filterUnreadOnly ? "Unread messages" : "All messages"}</h2>
          <span className="count-badge" title={countTitle}>
            {countPrefix}{totalEmails.toLocaleString()}
          </span>
        </div>
        <span className="list-sort">Newest first</span>
      </div>
      <form
        className="recipient-filter"
        onSubmit={(event) => {
          event.preventDefault();
          setFilters(recipient.trim(), filterUnreadOnly);
        }}
      >
        <label htmlFor="recipient-filter">
          <Icon name="filter" size={14} /> Recipient
        </label>
        <div className="recipient-filter-controls">
          <div className="recipient-input">
            <input
              id="recipient-filter"
              type="text"
              inputMode="email"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              placeholder="Filter by recipient"
              value={recipient}
              onChange={(event) => setRecipient(event.target.value)}
              aria-describedby="recipient-hint"
            />
            {(recipient || filterToAddress) && (
              <button
                type="button"
                className="icon-button"
                aria-label="Clear recipient filter"
                onClick={clear}
              >
                <Icon name="close" size={14} />
              </button>
            )}
          </div>
          <button
            className="button primary"
            type="submit"
            disabled={isLoadingList || recipient.trim() === filterToAddress}
          >
            Apply
          </button>
        </div>
        <p id="recipient-hint">
          Filter your inbox by the exact recipient address.
        </p>
      </form>
      <div className="list-tabs" aria-label="Read status filter">
        <button
          className={!filterUnreadOnly ? "active" : ""}
          aria-pressed={!filterUnreadOnly}
          onClick={() => setFilters(filterToAddress, false)}
        >
          All mail
        </button>
        <button
          className={filterUnreadOnly ? "active" : ""}
          aria-pressed={filterUnreadOnly}
          onClick={() => setFilters(filterToAddress, true)}
        >
          Unread <span className="tiny-dot" />
        </button>
        <button
          className="icon-button mobile-refresh"
          onClick={refreshList}
          disabled={isLoadingList}
          aria-label="Refresh inbox"
          title="Refresh inbox"
        >
          <Icon
            name="refresh"
            size={18}
            className={isLoadingList ? "spin" : ""}
          />
        </button>
      </div>
      {filterToAddress && (
        <div className="active-filter">
          <Icon name="filter" size={13} />
          <span className="truncate" title={filterToAddress}>
            {filterToAddress}
          </span>
          <button
            className="icon-button"
            aria-label="Remove active recipient filter"
            onClick={clear}
          >
            <Icon name="close" size={13} />
          </button>
        </div>
      )}
      <div className="message-scroll" ref={listRef} aria-busy={isLoadingList}>
        {isLoadingList && !emails.length ? (
          <div
            className="list-skeleton"
            role="status"
            aria-label="Loading messages"
          >
            {Array.from({ length: 6 }, (_, index) => (
              <div className="skeleton-row" key={index}>
                <div className="skeleton avatar" />
                <div>
                  <div className="skeleton line" />
                  <div className="skeleton line long" />
                  <div className="skeleton line short" />
                </div>
              </div>
            ))}
          </div>
        ) : emails.length === 0 ? (
          <div className="list-empty">
            <span className="empty-symbol">
              <Icon
                name={error ? "info" : anyFilter ? "filter" : "inbox"}
                size={27}
              />
            </span>
            <h3>
              {error
                ? "Couldn’t load your inbox"
                : anyFilter
                  ? "No matching messages"
                  : "No messages yet"}
            </h3>
            <p>
              {error
                ? "Check your connection and try again."
                : anyFilter
                  ? "There are no messages matching these filters."
                  : "Incoming messages will appear here."}
            </p>
            {error ? (
              <button className="button" onClick={refreshList}>
                Try again
              </button>
            ) : (
              anyFilter && (
                <button
                  className="button"
                  onClick={() => {
                    setRecipient("");
                    setFilters("", false);
                  }}
                >
                  Clear filters
                </button>
              )
            )}
          </div>
        ) : (
          <ul className="email-list">
            {emails.map((email, index) => {
              const name = senderName(email.sender);
              const previous = emails[index - 1];
              const date = new Date(email.receivedAt).toDateString();
              const showDate =
                !previous ||
                new Date(previous.receivedAt).toDateString() !== date;
              return (
                <li key={email.id}>
                  {showDate && (
                    <div className="date-divider">
                      {date === new Date().toDateString()
                        ? "Today"
                        : new Date(email.receivedAt).toLocaleDateString([], {
                            month: "long",
                            day: "numeric",
                          })}
                      <span />
                    </div>
                  )}
                  <button
                    className={`email-row ${!email.isRead ? "unread" : ""} ${selectedEmailId === email.id ? "selected" : ""}`}
                    aria-current={
                      selectedEmailId === email.id ? "true" : undefined
                    }
                    onClick={() => onOpen(email.id)}
                  >
                    <span
                      className={`sender-avatar ${senderColor(email.sender)}`}
                    >
                      {name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="email-row-content">
                      <span className="email-row-top">
                        <span className="sender-name truncate">{name}</span>
                        <time
                          dateTime={email.receivedAt}
                          title={fullDate(email.receivedAt)}
                        >
                          {shortDate(email.receivedAt)}
                        </time>
                      </span>
                      <span className="email-subject truncate">
                        {email.subject || "(no subject)"}
                      </span>
                      <span className="email-row-bottom">
                        <span className="recipient-label truncate">
                          {email.toAddress || email.address}
                        </span>
                        {email.verificationCode && (
                          <span
                            className="code-indicator"
                            title="Contains a verification code"
                          >
                            <Icon name="key" size={11} /> Code
                          </span>
                        )}
                        {!email.isRead && (
                          <span className="unread-dot" aria-label="Unread" />
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="list-pagination">
        <span>
          {isLoadingList
            ? "Updating messages…"
            : emails.length
              ? `${startIndex + 1}–${startIndex + emails.length} of ${countPrefix}${displayedTotal.toLocaleString()}`
              : "0 messages"}
        </span>
        <div>
          <button
            className="icon-button"
            aria-label="Previous page"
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
          <span>
            {currentPage} <span>/ {countPrefix}{pages}</span>
          </span>
          <button
            className="icon-button"
            aria-label="Next page"
            disabled={!hasMore || isLoadingList}
            onClick={() => {
              nextPage();
              listRef.current?.scrollTo(0, 0);
            }}
          >
            <Icon name="chevron" size={15} />
          </button>
        </div>
      </div>
    </section>
  );
}
