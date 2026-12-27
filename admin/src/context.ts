import { createContext, useContext } from "react";
import type { Email } from "./types";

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
  filterToAddress: string;
  filterUnreadOnly: boolean;
  isLoadingList: boolean;
  isLoadingDetail: boolean;
  isMutating: boolean;
  updatingReadIds: string[];
  error: string | null;
  detailError: string | null;
  lastUpdated: Date | null;
}
export interface AppContextType extends AppState {
  login: (url: string, secret: string) => void;
  logout: () => void;
  nextPage: () => void;
  prevPage: () => void;
  setFilters: (address: string, unread: boolean) => void;
  selectEmail: (id: string | null) => void;
  refreshList: () => void;
  pollNewEmails: () => void;
  refreshDetail: () => void;
  markAsRead: (id: string, isRead: boolean) => Promise<boolean>;
  markOpenedEmailRead: (id: string, isRead: boolean) => void;
  removeEmail: (id: string) => Promise<boolean>;
  clearError: () => void;
}
export const AppContext = createContext<AppContextType | undefined>(undefined);
export function useAppContext() {
  const context = useContext(AppContext);
  if (!context)
    throw new Error("useAppContext must be used within an AppProvider");
  return context;
}
