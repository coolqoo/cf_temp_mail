import { useCallback, useEffect, useMemo, useState } from "react";
import { mailConfig } from "../api";
import {
  useAppActions,
  useAuth,
  useEmailList,
  useMailboxes,
} from "../context";
import { useI18n } from "../i18n";
import type { AdminTab, MailConfig, MailScope, TopSection } from "../types";
import { endpointHost, normalizeDomain, splitEmail } from "../utils";
import AdminWorkspace from "./AdminWorkspace";
import CornerControls from "./CornerControls";
import Icon, { Brand } from "./Icon";
import MailWorkspace from "./MailWorkspace";
import "./AppShell.css";

interface RouteState {
  section: TopSection;
  adminTab: AdminTab;
}

function parseHash(): RouteState {
  const hash = window.location.hash.replace(/^#\/?/, "").toLowerCase();
  if (hash === "admin" || hash === "admin/outbound") {
    return { section: "admin", adminTab: "outbound" };
  }
  if (hash === "admin/mailboxes") {
    return { section: "admin", adminTab: "mailboxes" };
  }
  if (hash === "admin/connection") {
    return { section: "admin", adminTab: "connection" };
  }
  return { section: "mail", adminTab: "outbound" };
}

function hashFor(section: TopSection, adminTab: AdminTab) {
  return section === "admin" ? `#admin/${adminTab}` : "#mail";
}

export default function AppShell() {
  const { apiBaseUrl, apiSecret } = useAuth();
  const {
    autoRefresh,
    savedMailboxes,
    defaultDomain,
    discoveredAddresses,
  } = useMailboxes();
  const { pollNewEmails } = useAppActions();

  const { t } = useI18n();
  const [route, setRoute] = useState<RouteState>(() => parseHash());
  const [scope, setScope] = useState<MailScope>({ kind: "all" });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [composeSignal, setComposeSignal] = useState(0);
  const [config, setConfig] = useState<MailConfig | null>(null);
  const [configError, setConfigError] = useState(false);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [configVersion, setConfigVersion] = useState(0);

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((section: TopSection, adminTab: AdminTab) => {
    const targetHash = hashFor(section, adminTab);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    setRoute({ section, adminTab });
    if (section !== "mail") setDrawerOpen(false);
  }, []);

  const handleCloseDrawer = useCallback(() => setDrawerOpen(false), []);
  const handleOpenAdmin = useCallback(
    (tab: AdminTab) => navigate("admin", tab),
    [navigate],
  );

  useEffect(() => {
    const controller = new AbortController();
    mailConfig(apiBaseUrl, apiSecret, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setConfig(data);
        setConfigError(false);
        setConfigLoaded(true);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setConfig(null);
        setConfigError(true);
        setConfigLoaded(true);
      });
    return () => controller.abort();
  }, [apiBaseUrl, apiSecret, configVersion]);

  const isSentScope =
    scope.kind === "sent" ||
    (scope.kind === "mailbox" && scope.subview === "sent");

  useEffect(() => {
    if (!autoRefresh || route.section !== "mail" || isSentScope) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") pollNewEmails();
    }, 30000);
    return () => clearInterval(timer);
  }, [autoRefresh, route.section, isSentScope, pollNewEmails]);

  const availableDomains = useMemo(() => {
    const set = new Set<string>();
    const add = (raw?: string) => {
      const normalized = normalizeDomain(raw ?? "");
      if (normalized) set.add(normalized);
    };
    add(defaultDomain);
    if (config) {
      for (const sender of config.senders) {
        if (sender.startsWith("*@")) add(sender.slice(2));
        else add(splitEmail(sender).domain);
      }
    }
    for (const mb of savedMailboxes) add(splitEmail(mb.address).domain);
    for (const addr of discoveredAddresses) add(splitEmail(addr).domain);
    return Array.from(set);
  }, [defaultDomain, config, savedMailboxes, discoveredAddresses]);

  const inferredDomain = availableDomains[0] ?? "";

  const openMailboxInMail = (address: string) => {
    setScope({ kind: "mailbox", address, subview: "inbox" });
    navigate("mail", route.adminTab);
  };

  const triggerCompose = () => {
    navigate("mail", route.adminTab);
    setComposeSignal((n) => n + 1);
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#workspace-main">
        {t.topbar.skipToContent}
      </a>
      <header className="workspace-topbar">
        <div className="topbar-left">
          {route.section === "mail" && (
            <button
              type="button"
              className="icon-button mobile-menu-btn"
              aria-label={t.topbar.openMenu}
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen((prev) => !prev)}
            >
              <Icon name="menu" size={18} />
            </button>
          )}
          <button
            type="button"
            className="topbar-brand-btn"
            onClick={() => navigate("mail", route.adminTab)}
            aria-label={t.topbar.goToMail}
          >
            <Brand />
          </button>
          <nav className="topbar-nav" aria-label={t.topbar.sectionsLabel}>
            <button
              type="button"
              className={route.section === "mail" ? "active" : ""}
              aria-current={route.section === "mail" ? "page" : undefined}
              onClick={() => navigate("mail", route.adminTab)}
            >
              <Icon name="inbox" size={15} />
              <span>{t.topbar.mail}</span>
            </button>
            <button
              type="button"
              className={route.section === "admin" ? "active" : ""}
              aria-current={route.section === "admin" ? "page" : undefined}
              onClick={() => navigate("admin", route.adminTab)}
            >
              <Icon name="sliders" size={15} />
              <span>{t.topbar.admin}</span>
            </button>
          </nav>
        </div>
        <div className="topbar-right">
          {config && (
            <button
              type="button"
              className="button primary topbar-compose"
              onClick={triggerCompose}
            >
              <Icon name="compose" size={14} />
              <span className="topbar-compose-label">{t.topbar.compose}</span>
            </button>
          )}
          <button
            type="button"
            className="topbar-host"
            onClick={() => navigate("admin", "connection")}
            title={apiBaseUrl}
          >
            <Icon name="globe" size={14} />
            <span className="truncate">{endpointHost(apiBaseUrl)}</span>
          </button>
          <CornerControls />
        </div>
      </header>

      <WorkspaceErrorBar />

      <main className="workspace-body" id="workspace-main">
        {route.section === "mail" ? (
          <MailWorkspace
            scope={scope}
            onScopeChange={setScope}
            drawerOpen={drawerOpen}
            onCloseDrawer={handleCloseDrawer}
            config={config}
            inferredDomain={inferredDomain}
            composeSignal={composeSignal}
            onOpenAdmin={handleOpenAdmin}
          />
        ) : (
          <AdminWorkspace
            activeTab={route.adminTab}
            onTabChange={handleOpenAdmin}
            onBackToMail={() => navigate("mail", route.adminTab)}
            onOpenMailbox={openMailboxInMail}
            onOutboundSaved={() => setConfigVersion((v) => v + 1)}
            config={config}
            configError={configError}
            configLoaded={configLoaded}
            availableDomains={availableDomains}
            inferredDomain={inferredDomain}
          />
        )}
      </main>
    </div>
  );
}

function WorkspaceErrorBar() {
  const { error } = useEmailList();
  const { refreshList, clearError } = useAppActions();
  const { t } = useI18n();

  if (!error) return null;

  return (
    <div className="workspace-error-bar">
      <div className="inline-banner error" role="alert">
        <Icon name="alert" size={16} />
        <span>{error}</span>
        <button type="button" className="text-button" onClick={refreshList}>
          {t.common.refresh}
        </button>
        <button
          type="button"
          className="icon-button"
          onClick={clearError}
          aria-label={t.topbar.dismissError}
        >
          <Icon name="close" size={15} />
        </button>
      </div>
    </div>
  );
}
