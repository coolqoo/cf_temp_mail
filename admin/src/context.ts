import { createContext, useContext } from "react";
import type { Email, SavedMailbox } from "./types";

export interface EmailFilters {
  address?: string;
  toAddress?: string;
  unreadOnly?: boolean;
}

export type AddMailboxResult =
  | { ok: true; mailbox: SavedMailbox; existed: boolean }
  | { ok: false; error: string };

export type UpdateMailboxResult = { ok: true } | { ok: false; error: string };

export interface AppState {
  apiBaseUrl: string;
  apiSecret: string;
  isAuthenticated: boolean;
  emails: Email[];
  totalEmails: number;
  totalEmailsEstimated: boolean;
  currentPage: number;
  pageSize: number;
  hasMore: boolean;
  selectedEmailId: string | null;
  selectedEmailDetail: Email | null;
  filterAddress: string;
  filterToAddress: string;
  filterUnreadOnly: boolean;
  isLoadingList: boolean;
  isLoadingDetail: boolean;
  isMutating: boolean;
  updatingReadIds: string[];
  error: string | null;
  detailError: string | null;
  lastUpdated: Date | null;
  autoRefresh: boolean;
  savedMailboxes: SavedMailbox[];
  defaultDomain: string;
  discoveredAddresses: string[];
}

export interface AppContextType extends AppState {
  login: (url: string, secret: string) => void;
  logout: () => void;
  nextPage: () => void;
  prevPage: () => void;
  setFilters: (next: EmailFilters) => void;
  selectEmail: (id: string | null) => void;
  refreshList: () => void;
  pollNewEmails: () => void;
  refreshDetail: () => void;
  markAsRead: (id: string, isRead: boolean) => Promise<boolean>;
  markOpenedEmailRead: (id: string, isRead: boolean) => void;
  removeEmail: (id: string) => Promise<boolean>;
  clearError: () => void;
  setAutoRefresh: (enabled: boolean) => void;
  addMailbox: (rawAddress: string, label?: string) => AddMailboxResult;
  updateMailbox: (
    id: string,
    patch: { label?: string; address?: string },
  ) => UpdateMailboxResult;
  removeMailbox: (id: string) => void;
  setDefaultDomain: (domain: string) => void;
}

export const AppContext = createContext<AppContextType | undefined>(undefined);

export function useAppContext() {
  const context = useContext(AppContext);
  if (!context)
    throw new Error("useAppContext must be used within an AppProvider");
  return context;
}
