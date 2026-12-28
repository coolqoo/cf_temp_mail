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

export interface AuthContextType {
  apiBaseUrl: string;
  apiSecret: string;
  isAuthenticated: boolean;
}

export interface MailboxesContextType {
  autoRefresh: boolean;
  savedMailboxes: SavedMailbox[];
  defaultDomain: string;
  discoveredAddresses: string[];
}

export interface EmailListContextType {
  emails: Email[];
  totalEmails: number;
  totalEmailsEstimated: boolean;
  currentPage: number;
  pageSize: number;
  hasMore: boolean;
  filterAddress: string;
  filterToAddress: string;
  filterUnreadOnly: boolean;
  isLoadingList: boolean;
  error: string | null;
  lastUpdated: Date | null;
}

export interface EmailDetailContextType {
  selectedEmailId: string | null;
  selectedEmailDetail: Email | null;
  isLoadingDetail: boolean;
  detailError: string | null;
  isMutating: boolean;
  updatingReadIds: string[];
}

export interface AppActionsContextType {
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

export const AuthContext = createContext<AuthContextType | undefined>(
  undefined,
);
export const MailboxesContext = createContext<MailboxesContextType | undefined>(
  undefined,
);
export const EmailListContext = createContext<EmailListContextType | undefined>(
  undefined,
);
export const EmailDetailContext = createContext<
  EmailDetailContextType | undefined
>(undefined);
export const AppActionsContext = createContext<
  AppActionsContextType | undefined
>(undefined);

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AppProvider");
  return context;
}

export function useMailboxes() {
  const context = useContext(MailboxesContext);
  if (!context)
    throw new Error("useMailboxes must be used within an AppProvider");
  return context;
}

export function useEmailList() {
  const context = useContext(EmailListContext);
  if (!context)
    throw new Error("useEmailList must be used within an AppProvider");
  return context;
}

export function useEmailDetail() {
  const context = useContext(EmailDetailContext);
  if (!context)
    throw new Error("useEmailDetail must be used within an AppProvider");
  return context;
}

export function useAppActions() {
  const context = useContext(AppActionsContext);
  if (!context)
    throw new Error("useAppActions must be used within an AppProvider");
  return context;
}
