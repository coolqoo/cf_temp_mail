import { lazy, useEffect, useRef } from "react";
import { useI18n } from "../i18n";
import type { AdminTab, MailConfig } from "../types";
import Icon from "./Icon";
import LazyBoundary from "./LazyBoundary";
import "./AdminWorkspace.css";

const AdminConnection = lazy(() => import("./AdminConnection"));
const AdminMailboxes = lazy(() => import("./AdminMailboxes"));
const AdminOutbound = lazy(() => import("./AdminOutbound"));

export default function AdminWorkspace({
  activeTab,
  onTabChange,
  onBackToMail,
  onOpenMailbox,
  onOutboundSaved,
  config,
  configError,
  configLoaded,
  availableDomains,
  inferredDomain,
}: {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  onBackToMail: () => void;
  onOpenMailbox: (address: string) => void;
  onOutboundSaved: () => void;
  config: MailConfig | null;
  configError: boolean;
  configLoaded: boolean;
  availableDomains: string[];
  inferredDomain: string;
}) {
  const { t } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [activeTab]);

  const tabs: Array<{
    id: AdminTab;
    label: string;
    icon: "send" | "at" | "globe";
  }> = [
    { id: "outbound", label: t.admin.outbound, icon: "send" },
    { id: "mailboxes", label: t.admin.mailboxes, icon: "at" },
    { id: "connection", label: t.admin.connection, icon: "globe" },
  ];

  return (
    <div className="admin-workspace">
      <nav className="admin-subnav" aria-label={t.admin.navLabel}>
        <div className="admin-subnav-links">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`admin-subnav-btn${activeTab === tab.id ? " active" : ""}`}
              aria-current={activeTab === tab.id ? "page" : undefined}
              onClick={() => onTabChange(tab.id)}
            >
              <Icon name={tab.icon} size={16} />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="admin-back-btn"
          onClick={onBackToMail}
        >
          <Icon name="back" size={15} />
          <span>{t.admin.backToMail}</span>
        </button>
      </nav>

      <div className="admin-content-scroll" ref={scrollRef}>
        <LazyBoundary resetKey={activeTab}>
          {activeTab === "outbound" ? (
            <AdminOutbound onSaved={onOutboundSaved} />
          ) : activeTab === "mailboxes" ? (
            <AdminMailboxes
              availableDomains={availableDomains}
              inferredDomain={inferredDomain}
              onOpenMailbox={onOpenMailbox}
            />
          ) : (
            <AdminConnection
              config={config}
              configError={configError}
              configLoaded={configLoaded}
              onOpenOutbound={() => onTabChange("outbound")}
            />
          )}
        </LazyBoundary>
      </div>
    </div>
  );
}
