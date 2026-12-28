import { lazy, useEffect, useRef, useState } from "react";
import { useAppContext } from "../context";
import type { AdminTab, Email, MailConfig, MailScope, SentItem } from "../types";
import { senderMatchesConfig } from "../utils";
import DetailPane from "./DetailPane";
import LazyBoundary from "./LazyBoundary";
import MailboxRail from "./MailboxRail";
import MessageListPane from "./MessageListPane";
import "./MailWorkspace.css";

const ComposePane = lazy(() => import("./ComposePane"));
const SentDetailPane = lazy(() => import("./SentDetailPane"));

type ComposeState =
  | null
  | { mode: "new"; defaultFrom?: string }
  | { mode: "reply"; email: Email };

export default function MailWorkspace({
  scope,
  onScopeChange,
  drawerOpen,
  onCloseDrawer,
  config,
  inferredDomain,
  composeSignal,
  onOpenAdmin,
}: {
  scope: MailScope;
  onScopeChange: (next: MailScope) => void;
  drawerOpen: boolean;
  onCloseDrawer: () => void;
  config: MailConfig | null;
  inferredDomain: string;
  composeSignal: number;
  onOpenAdmin: (tab: AdminTab) => void;
}) {
  const {
    selectedEmailId,
    selectEmail,
    setFilters,
    filterAddress,
    filterToAddress,
    filterUnreadOnly,
  } = useAppContext();

  const [selectedSentItem, setSelectedSentItem] = useState<SentItem | null>(
    null,
  );
  const [composeState, setComposeState] = useState<ComposeState>(null);
  const [sentRefreshKey, setSentRefreshKey] = useState(0);
  const [sentAcceptedNotice, setSentAcceptedNotice] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const lastComposeSignal = useRef(composeSignal);
  const mobileReaderOpenRef = useRef(false);
  const prevScopeKindRef = useRef(scope.kind);

  const isSentMode =
    scope.kind === "sent" ||
    (scope.kind === "mailbox" && scope.subview === "sent");

  // Sync sidebar scope into inbox API filters when viewing inbox/unread scopes.
  useEffect(() => {
    const prevKind = prevScopeKindRef.current;
    prevScopeKindRef.current = scope.kind;
    if (scope.kind === "all") {
      if (prevKind === "mailbox") {
        setFilters({ address: "", toAddress: "", unreadOnly: false });
      } else {
        if (filterUnreadOnly) setFilters({ unreadOnly: false });
        if (filterAddress) setFilters({ address: "" });
      }
    } else if (scope.kind === "unread") {
      if (prevKind === "mailbox") {
        setFilters({ address: "", toAddress: "", unreadOnly: true });
      } else {
        if (!filterUnreadOnly) setFilters({ unreadOnly: true });
        if (filterAddress) setFilters({ address: "" });
      }
    } else if (scope.kind === "mailbox" && scope.subview !== "sent") {
      const wantUnread = scope.subview === "unread";
      if (
        filterAddress !== "" ||
        filterToAddress !== scope.address ||
        filterUnreadOnly !== wantUnread
      ) {
        setFilters({
          address: "",
          toAddress: scope.address,
          unreadOnly: wantUnread,
        });
      }
    }
    // Intentionally react on scope transitions only so ad-hoc filters inside All/Unread stay usable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  // Open inline composer when topbar Compose button is pressed.
  useEffect(() => {
    if (composeSignal === lastComposeSignal.current || !config) return;
    lastComposeSignal.current = composeSignal;
    const activeAddress = scope.kind === "mailbox" ? scope.address : "";
    const defaultFrom =
      activeAddress && senderMatchesConfig(config.senders, activeAddress)
        ? activeAddress
        : undefined;
    if (
      window.matchMedia("(max-width: 767px)").matches &&
      !history.state?.tmReader
    ) {
      history.pushState({ ...history.state, tmReader: true }, "");
    }
    setSelectedSentItem(null);
    setComposeState({ mode: "new", defaultFrom });
  }, [composeSignal, config, scope]);

  // Close mobile drawer on Escape.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseDrawer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen, onCloseDrawer]);

  const hasReaderOpen = !!(
    composeState ||
    (isSentMode ? selectedSentItem : selectedEmailId)
  );
  mobileReaderOpenRef.current = hasReaderOpen;

  // Browser back button closes reader on narrow viewports.
  useEffect(() => {
    const onPop = () => {
      if (mobileReaderOpenRef.current) {
        setComposeState(null);
        setSelectedSentItem(null);
        selectEmail(null);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [selectEmail]);

  const pushMobileHistory = () => {
    if (
      window.matchMedia("(max-width: 767px)").matches &&
      !history.state?.tmReader
    ) {
      history.pushState({ ...history.state, tmReader: true }, "");
    }
  };

  const closeReader = () => {
    if (history.state?.tmReader) {
      history.back();
    } else {
      setComposeState(null);
      setSelectedSentItem(null);
      selectEmail(null);
    }
  };

  const changeScope = (next: MailScope) => {
    onScopeChange(next);
    setSelectedSentItem(null);
    setComposeState(null);
    setSentAcceptedNotice(false);
    selectEmail(null);
    if (next.kind === "all") {
      setFilters({ address: "", toAddress: "", unreadOnly: false });
    } else if (next.kind === "unread") {
      setFilters({ address: "", toAddress: "", unreadOnly: true });
    } else if (next.kind === "mailbox" && next.subview !== "sent") {
      setFilters({
        address: "",
        toAddress: next.address,
        unreadOnly: next.subview === "unread",
      });
    }
    onCloseDrawer();
  };

  const handleOpenEmail = (id: string) => {
    pushMobileHistory();
    setComposeState(null);
    setSelectedSentItem(null);
    selectEmail(id);
  };

  const handleOpenSent = (item: SentItem) => {
    pushMobileHistory();
    setComposeState(null);
    selectEmail(null);
    setSelectedSentItem(item);
  };

  const handleReply = (email: Email) => {
    pushMobileHistory();
    setSelectedSentItem(null);
    setComposeState({ mode: "reply", email });
  };

  const handleComposeForAddress = (address?: string) => {
    if (!config) return;
    pushMobileHistory();
    setSelectedSentItem(null);
    const defaultFrom =
      address && senderMatchesConfig(config.senders, address)
        ? address
        : undefined;
    setComposeState({ mode: "new", defaultFrom });
  };

  const handleAccepted = () => {
    setComposeState(null);
    selectEmail(null);
    setSelectedSentItem(null);
    setSentAcceptedNotice(true);
    setSentRefreshKey((k) => k + 1);
    if (scope.kind === "mailbox") {
      onScopeChange({ ...scope, subview: "sent" });
    } else {
      onScopeChange({ kind: "sent" });
    }
  };

  return (
    <div
      className={`mail-workspace${drawerOpen ? " drawer-open" : ""}${hasReaderOpen ? " has-reader-open" : ""}`}
    >
      <div
        className="rail-backdrop"
        aria-hidden="true"
        onClick={onCloseDrawer}
      />

      <MailboxRail
        scope={scope}
        drawerOpen={drawerOpen}
        inferredDomain={inferredDomain}
        onSelectScope={changeScope}
        onCloseDrawer={onCloseDrawer}
        onOpenAdmin={onOpenAdmin}
      />

      <MessageListPane
        scope={scope}
        listRef={listRef}
        config={config}
        selectedSentId={selectedSentItem?.id ?? null}
        sentRefreshKey={sentRefreshKey}
        sentAcceptedNotice={sentAcceptedNotice}
        onDismissSentNotice={() => setSentAcceptedNotice(false)}
        onScopeChange={(next) => {
          onScopeChange(next);
          setSelectedSentItem(null);
          selectEmail(null);
        }}
        onOpenEmail={handleOpenEmail}
        onOpenSent={handleOpenSent}
        onCompose={config ? handleComposeForAddress : undefined}
      />

      <div className="pane-reader-slot">
        {composeState && config ? (
          <LazyBoundary
            resetKey={
              composeState.mode === "reply"
                ? `reply-${composeState.email.id}`
                : `new-${composeState.defaultFrom ?? "any"}`
            }
          >
            <ComposePane
              key={
                composeState.mode === "reply"
                  ? `reply-${composeState.email.id}`
                  : `new-${composeState.defaultFrom ?? "any"}`
              }
              config={config}
              reply={composeState.mode === "reply" ? composeState.email : undefined}
              defaultFrom={
                composeState.mode === "new" ? composeState.defaultFrom : undefined
              }
              onClose={closeReader}
              onAccepted={handleAccepted}
            />
          </LazyBoundary>
        ) : isSentMode ? (
          <LazyBoundary resetKey={`sent-${selectedSentItem?.id ?? "empty"}`}>
            <SentDetailPane
              item={selectedSentItem}
              onBack={closeReader}
              onCompose={config ? () => handleComposeForAddress() : undefined}
            />
          </LazyBoundary>
        ) : (
          <DetailPane
            onBack={closeReader}
            onReply={config ? handleReply : undefined}
            onCompose={config ? () => handleComposeForAddress() : undefined}
          />
        )}
      </div>
    </div>
  );
}
