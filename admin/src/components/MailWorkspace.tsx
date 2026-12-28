import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAppActions, useEmailDetail } from "../context";
import type { AdminTab, Email, MailConfig, MailScope, SentItem } from "../types";
import { senderMatchesConfig } from "../utils";
import ComposePane from "./ComposePane";
import DetailPane from "./DetailPane";
import MailboxRail from "./MailboxRail";
import MessageListPane from "./MessageListPane";
import SentDetailPane from "./SentDetailPane";
import "./MailWorkspace.css";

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
  const { selectedEmailId } = useEmailDetail();
  const { selectEmail, setFilters } = useAppActions();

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
        setFilters({ address: "", unreadOnly: false });
      }
    } else if (scope.kind === "unread") {
      if (prevKind === "mailbox") {
        setFilters({ address: "", toAddress: "", unreadOnly: true });
      } else {
        setFilters({ address: "", unreadOnly: true });
      }
    } else if (scope.kind === "mailbox" && scope.subview !== "sent") {
      setFilters({
        address: "",
        toAddress: scope.address,
        unreadOnly: scope.subview === "unread",
      });
    }
  }, [scope, setFilters]);

  // Open inline composer when topbar Compose button is pressed.
  useEffect(() => {
    if (composeSignal === lastComposeSignal.current || !config) return;
    let cancelled = false;
    const activeAddress = scope.kind === "mailbox" ? scope.address : "";
    const defaultFrom =
      activeAddress && senderMatchesConfig(config.senders, activeAddress)
        ? activeAddress
        : undefined;
    queueMicrotask(() => {
      if (cancelled || composeSignal === lastComposeSignal.current) return;
      lastComposeSignal.current = composeSignal;
      if (
        window.matchMedia("(max-width: 767px)").matches &&
        !history.state?.tmReader
      ) {
        history.pushState({ ...history.state, tmReader: true }, "");
      }
      setSelectedSentItem(null);
      setComposeState({ mode: "new", defaultFrom });
    });
    return () => {
      cancelled = true;
    };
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
  useLayoutEffect(() => {
    mobileReaderOpenRef.current = hasReaderOpen;
  }, [hasReaderOpen]);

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

  const pushMobileHistory = useCallback(() => {
    if (
      window.matchMedia("(max-width: 767px)").matches &&
      !history.state?.tmReader
    ) {
      history.pushState({ ...history.state, tmReader: true }, "");
    }
  }, []);

  const closeReader = useCallback(() => {
    if (history.state?.tmReader) {
      history.back();
    } else {
      setComposeState(null);
      setSelectedSentItem(null);
      selectEmail(null);
    }
  }, [selectEmail]);

  const changeScope = useCallback(
    (next: MailScope) => {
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
    },
    [onScopeChange, selectEmail, setFilters, onCloseDrawer],
  );

  const handleOpenEmail = useCallback(
    (id: string) => {
      pushMobileHistory();
      setComposeState(null);
      setSelectedSentItem(null);
      selectEmail(id);
    },
    [pushMobileHistory, selectEmail],
  );

  const handleOpenSent = useCallback(
    (item: SentItem) => {
      pushMobileHistory();
      setComposeState(null);
      selectEmail(null);
      setSelectedSentItem(item);
    },
    [pushMobileHistory, selectEmail],
  );

  const handleReply = useCallback(
    (email: Email) => {
      pushMobileHistory();
      setSelectedSentItem(null);
      setComposeState({ mode: "reply", email });
    },
    [pushMobileHistory],
  );

  const handleComposeForAddress = useCallback(
    (address?: string) => {
      if (!config) return;
      pushMobileHistory();
      setSelectedSentItem(null);
      const defaultFrom =
        address && senderMatchesConfig(config.senders, address)
          ? address
          : undefined;
      setComposeState({ mode: "new", defaultFrom });
    },
    [config, pushMobileHistory],
  );

  const handleComposeDefault = useCallback(() => {
    handleComposeForAddress();
  }, [handleComposeForAddress]);

  const handleDismissSentNotice = useCallback(
    () => setSentAcceptedNotice(false),
    [],
  );

  const handleListScopeChange = useCallback(
    (next: MailScope) => {
      onScopeChange(next);
      setSelectedSentItem(null);
      selectEmail(null);
    },
    [onScopeChange, selectEmail],
  );

  const handleAccepted = useCallback(() => {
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
  }, [onScopeChange, scope, selectEmail]);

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
        onDismissSentNotice={handleDismissSentNotice}
        onScopeChange={handleListScopeChange}
        onOpenEmail={handleOpenEmail}
        onOpenSent={handleOpenSent}
        onCompose={config ? handleComposeForAddress : undefined}
      />

      <div className="pane-reader-slot">
        {composeState && config ? (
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
        ) : isSentMode ? (
          <SentDetailPane
            item={selectedSentItem}
            onBack={closeReader}
            onCompose={config ? handleComposeDefault : undefined}
          />
        ) : (
          <DetailPane
            onBack={closeReader}
            onReply={config ? handleReply : undefined}
            onCompose={config ? handleComposeDefault : undefined}
          />
        )}
      </div>
    </div>
  );
}
