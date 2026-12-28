import {
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import {
  fetchEmails,
  updateEmailStatus,
  deleteEmail,
  getEmailDetail,
} from "./api";
import {
  AppContext,
  type AddMailboxResult,
  type AppState,
  type EmailFilters,
  type UpdateMailboxResult,
} from "./context";
import { getMessages } from "./i18n";
import {
  loadAutoRefresh,
  loadDefaultDomain,
  loadMailboxes,
  saveAutoRefresh,
  saveDefaultDomain,
  saveMailboxes,
} from "./mailboxes";
import type { SavedMailbox } from "./types";
import {
  isValidBareEmail,
  normalizeDomain,
  senderAddress,
  splitEmail,
} from "./utils";

const baseState: AppState = {
  apiBaseUrl: "",
  apiSecret: "",
  isAuthenticated: false,
  emails: [],
  totalEmails: 0,
  totalEmailsEstimated: false,
  currentPage: 1,
  pageSize: 20,
  hasMore: false,
  selectedEmailId: null,
  selectedEmailDetail: null,
  filterAddress: "",
  filterToAddress: "",
  filterUnreadOnly: false,
  isLoadingList: false,
  isLoadingDetail: false,
  isMutating: false,
  updatingReadIds: [],
  error: null,
  detailError: null,
  lastUpdated: null,
  autoRefresh: false,
  savedMailboxes: [],
  defaultDomain: "",
  discoveredAddresses: [],
};

const message = (error: unknown) =>
  error instanceof Error ? error.message : getMessages().errors.generic;

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => {
    try {
      const apiBaseUrl = (localStorage.getItem("tm_api_url") || "").replace(
        /\/+$/,
        "",
      );
      const apiSecret = localStorage.getItem("tm_api_secret") || "";
      const isAuthenticated = !!(apiBaseUrl && apiSecret);
      return {
        ...baseState,
        apiBaseUrl,
        apiSecret,
        isAuthenticated,
        autoRefresh: loadAutoRefresh(),
        savedMailboxes: isAuthenticated ? loadMailboxes(apiBaseUrl) : [],
        defaultDomain: isAuthenticated ? loadDefaultDomain(apiBaseUrl) : "",
      };
    } catch {
      return baseState;
    }
  });

  const [listVersion, setListVersion] = useState(0);
  const [detailVersion, setDetailVersion] = useState(0);
  const session = useRef(0);
  const openedEmail = useRef<string | null>(null);
  const readLocks = useRef(new Set<string>());
  const deleteLock = useRef(false);
  // Fetch COUNT(*) once per filter / manual page-1 refresh; skip it for cursor paging, reads, deletes, and idle polls.
  const needTotalRef = useRef(true);
  const pageCursorsRef = useRef<Array<string | null>>([null]);
  const nextCursorRef = useRef<string | null>(null);
  // Reconcile responses that began before a successful status change.
  const statusRevision = useRef(0);
  const changedStatuses = useRef(
    new Map<string, { revision: number; isRead: boolean }>(),
  );

  const {
    apiBaseUrl,
    apiSecret,
    isAuthenticated,
    currentPage,
    pageSize,
    hasMore,
    filterAddress,
    filterToAddress,
    filterUnreadOnly,
    selectedEmailId,
    isLoadingList,
  } = state;

  const update = useCallback(
    (data: Partial<AppState>) => setState((prev) => ({ ...prev, ...data })),
    [],
  );

  const clearError = useCallback(() => update({ error: null }), [update]);

  const logout = useCallback(() => {
    session.current++;
    openedEmail.current = null;
    changedStatuses.current.clear();
    needTotalRef.current = true;
    pageCursorsRef.current = [null];
    nextCursorRef.current = null;
    try {
      localStorage.removeItem("tm_api_url");
      localStorage.removeItem("tm_api_secret");
    } catch {
      /* The session still ends when storage is unavailable. */
    }
    setState((prev) => ({
      ...baseState,
      autoRefresh: prev.autoRefresh,
    }));
  }, []);

  const login = useCallback((url: string, secret: string) => {
    session.current++;
    openedEmail.current = null;
    changedStatuses.current.clear();
    needTotalRef.current = true;
    pageCursorsRef.current = [null];
    nextCursorRef.current = null;
    const cleanUrl = url.replace(/\/+$/, "");
    try {
      localStorage.setItem("tm_api_url", cleanUrl);
      localStorage.setItem("tm_api_secret", secret);
    } catch {
      /* The connection remains usable for this session. */
    }
    setState((prev) => ({
      ...baseState,
      apiBaseUrl: cleanUrl,
      apiSecret: secret,
      isAuthenticated: true,
      isLoadingList: true,
      autoRefresh: prev.autoRefresh,
      savedMailboxes: loadMailboxes(cleanUrl),
      defaultDomain: loadDefaultDomain(cleanUrl),
    }));
  }, []);

  const handleFailure = useCallback(
    (error: unknown) => {
      if (message(error) === "Unauthorized") {
        logout();
        update({
          error: getMessages().errors.sessionExpired,
        });
      } else update({ error: message(error) });
    },
    [logout, update],
  );

  useEffect(() => {
    if (!isAuthenticated) return;
    const controller = new AbortController();
    const revision = statusRevision.current;
    const activeSession = session.current;
    const cursor =
      currentPage === 1 ? null : (pageCursorsRef.current[currentPage - 1] ?? null);
    const wantTotal = currentPage === 1 && needTotalRef.current;

    fetchEmails(apiBaseUrl, apiSecret, {
      pageSize,
      page: currentPage,
      cursor,
      address: filterAddress || undefined,
      toAddress: filterToAddress || undefined,
      unreadOnly: filterUnreadOnly,
      includeTotal: wantTotal,
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted || session.current !== activeSession)
          return;
        const reconciled = data.items.map((email) => {
          const change = changedStatuses.current.get(email.id);
          return change && change.revision > revision
            ? { ...email, isRead: change.isRead }
            : email;
        });
        const visibleEmails = filterUnreadOnly
          ? reconciled.filter((email) => !email.isRead)
          : reconciled;
        const serverHasMore =
          typeof data.hasMore === "boolean"
            ? data.hasMore
            : typeof data.total === "number"
              ? currentPage * pageSize < data.total
              : false;
        nextCursorRef.current = data.nextCursor ?? null;
        if (wantTotal && typeof data.total === "number") {
          needTotalRef.current = false;
        }

        setState((prev) => {
          if (visibleEmails.length === 0 && currentPage > 1 && !serverHasMore) {
            needTotalRef.current = false;
            pageCursorsRef.current = pageCursorsRef.current.slice(
              0,
              currentPage - 1,
            );
            return {
              ...prev,
              currentPage: currentPage - 1,
              isLoadingList: true,
              hasMore: false,
            };
          }
          const observedCount =
            (currentPage - 1) * pageSize + visibleEmails.length;
          const totalEmailsEstimated = typeof data.total !== "number";
          const totalEmails = totalEmailsEstimated
            ? serverHasMore
              ? Math.max(prev.totalEmails, observedCount + 1)
              : observedCount
            : Math.max(
                0,
                data.total! - (reconciled.length - visibleEmails.length),
              );
          const current = reconciled.find(
            (email) => email.id === prev.selectedEmailId,
          );
          // Collect unique bare recipient addresses (preferring to_address) seen during this session (capped at 50).
          const seen = new Set(prev.discoveredAddresses);
          for (const email of data.items) {
            const raw = (email.toAddress || email.address)?.trim() ?? "";
            const candidate = (
              isValidBareEmail(raw) ? raw : senderAddress(raw)
            )
              .trim()
              .toLowerCase();
            if (candidate && isValidBareEmail(candidate) && seen.size < 50)
              seen.add(candidate);
          }
          const discoveredAddresses =
            seen.size === prev.discoveredAddresses.length
              ? prev.discoveredAddresses
              : Array.from(seen);

          return {
            ...prev,
            emails: visibleEmails,
            totalEmails,
            totalEmailsEstimated,
            hasMore: serverHasMore,
            isLoadingList: false,
            lastUpdated: new Date(),
            discoveredAddresses,
            selectedEmailDetail:
              current && prev.selectedEmailDetail
                ? { ...prev.selectedEmailDetail, isRead: current.isRead }
                : prev.selectedEmailDetail,
          };
        });
      })
      .catch((error) => {
        if (controller.signal.aborted || session.current !== activeSession)
          return;
        update({ isLoadingList: false });
        handleFailure(error);
      });
    return () => controller.abort();
  }, [
    apiBaseUrl,
    apiSecret,
    currentPage,
    pageSize,
    filterAddress,
    filterToAddress,
    filterUnreadOnly,
    isAuthenticated,
    listVersion,
    update,
    handleFailure,
  ]);

  useEffect(() => {
    if (!selectedEmailId || !isAuthenticated) return;
    const controller = new AbortController();
    const revision = statusRevision.current;
    getEmailDetail(apiBaseUrl, apiSecret, selectedEmailId, controller.signal)
      .then((detail) => {
        if (controller.signal.aborted) return;
        const change = changedStatuses.current.get(detail.id);
        update({
          selectedEmailDetail:
            change && change.revision > revision
              ? { ...detail, isRead: change.isRead }
              : detail,
          isLoadingDetail: false,
          detailError: null,
        });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (message(error) === "Unauthorized") handleFailure(error);
        else
          update({
            selectedEmailDetail: null,
            isLoadingDetail: false,
            detailError: message(error),
          });
      });
    return () => controller.abort();
  }, [
    selectedEmailId,
    apiBaseUrl,
    apiSecret,
    isAuthenticated,
    detailVersion,
    update,
    handleFailure,
  ]);

  const selectEmail = useCallback(
    (id: string | null) => {
      openedEmail.current = null;
      update({
        selectedEmailId: id,
        selectedEmailDetail: null,
        isLoadingDetail: !!id,
        detailError: null,
      });
      setDetailVersion((version) => version + 1);
    },
    [update],
  );

  const refreshList = useCallback(() => {
    needTotalRef.current = currentPage === 1;
    update({ isLoadingList: true, error: null });
    setListVersion((version) => version + 1);
  }, [currentPage, update]);

  const pollNewEmails = useCallback(() => {
    if (!isAuthenticated || isLoadingList || currentPage !== 1) return;
    needTotalRef.current = false;
    update({ isLoadingList: true });
    setListVersion((version) => version + 1);
  }, [isAuthenticated, isLoadingList, currentPage, update]);

  const refreshDetail = useCallback(() => {
    update({ isLoadingDetail: true, detailError: null });
    setDetailVersion((version) => version + 1);
  }, [update]);

  const nextPage = useCallback(() => {
    if (!hasMore || isLoadingList) return;
    needTotalRef.current = false;
    openedEmail.current = null;
    pageCursorsRef.current = [
      ...pageCursorsRef.current.slice(0, currentPage),
      nextCursorRef.current,
    ];
    setState((prev) => ({
      ...prev,
      currentPage: prev.currentPage + 1,
      isLoadingList: true,
      selectedEmailId: null,
      selectedEmailDetail: null,
    }));
  }, [hasMore, isLoadingList, currentPage]);

  const prevPage = useCallback(() => {
    if (currentPage <= 1 || isLoadingList) return;
    needTotalRef.current = false;
    openedEmail.current = null;
    setState((prev) => ({
      ...prev,
      currentPage: Math.max(1, prev.currentPage - 1),
      isLoadingList: true,
      selectedEmailId: null,
      selectedEmailDetail: null,
    }));
  }, [currentPage, isLoadingList]);

  const setFilters = useCallback(
    (next: EmailFilters) => {
      const address = (next.address ?? filterAddress).trim().toLowerCase();
      const toAddress = (next.toAddress ?? filterToAddress).trim();
      const unreadOnly = next.unreadOnly ?? filterUnreadOnly;
      if (
        address === filterAddress &&
        toAddress === filterToAddress &&
        unreadOnly === filterUnreadOnly
      ) {
        return;
      }
      needTotalRef.current = true;
      pageCursorsRef.current = [null];
      nextCursorRef.current = null;
      openedEmail.current = null;
      setState((prev) => {
        if (
          address === prev.filterAddress &&
          toAddress === prev.filterToAddress &&
          unreadOnly === prev.filterUnreadOnly
        ) {
          return prev;
        }
        return {
          ...prev,
          filterAddress: address,
          filterToAddress: toAddress,
          filterUnreadOnly: unreadOnly,
          currentPage: 1,
          hasMore: false,
          selectedEmailId: null,
          selectedEmailDetail: null,
          isLoadingList: true,
        };
      });
    },
    [filterAddress, filterToAddress, filterUnreadOnly],
  );

  const markAsRead = useCallback(
    async (id: string, isRead: boolean): Promise<boolean> => {
      const activeSession = session.current;
      const lockKey = `${activeSession}:${id}`;
      if (readLocks.current.has(lockKey)) return false;
      readLocks.current.add(lockKey);
      setState((prev) => ({
        ...prev,
        updatingReadIds: [...prev.updatingReadIds, id],
      }));
      try {
        await updateEmailStatus(apiBaseUrl, apiSecret, id, isRead);
        if (session.current !== activeSession) return false;
        changedStatuses.current.set(id, {
          revision: ++statusRevision.current,
          isRead,
        });
        let shouldReloadUnread = false;
        setState((prev) => {
          const existsInList = prev.emails.some((email) => email.id === id);
          const removing = prev.filterUnreadOnly && isRead && existsInList;
          const nextEmails = removing
            ? prev.emails.filter((email) => email.id !== id)
            : prev.emails.map((email) =>
                email.id === id ? { ...email, isRead } : email,
              );
          const delta = prev.filterUnreadOnly
            ? removing
              ? -1
              : !isRead && !existsInList
                ? 1
                : 0
            : 0;
          if (
            prev.filterUnreadOnly &&
            ((!isRead && !existsInList) ||
              (removing && nextEmails.length === 0 && prev.hasMore))
          ) {
            shouldReloadUnread = true;
          }
          return {
            ...prev,
            emails: nextEmails,
            totalEmails: Math.max(0, prev.totalEmails + delta),
            selectedEmailDetail:
              prev.selectedEmailDetail?.id === id
                ? { ...prev.selectedEmailDetail, isRead }
                : prev.selectedEmailDetail,
          };
        });
        if (shouldReloadUnread) {
          needTotalRef.current = false;
          setListVersion((version) => version + 1);
        }
        return true;
      } catch (error) {
        if (session.current === activeSession) handleFailure(error);
        return false;
      } finally {
        readLocks.current.delete(lockKey);
        if (session.current === activeSession)
          setState((prev) => ({
            ...prev,
            updatingReadIds: prev.updatingReadIds.filter(
              (value) => value !== id,
            ),
          }));
      }
    },
    [apiBaseUrl, apiSecret, handleFailure],
  );

  const markOpenedEmailRead = useCallback(
    (id: string, isRead: boolean) => {
      if (openedEmail.current === id) return;
      openedEmail.current = id;
      if (!isRead) void markAsRead(id, true);
    },
    [markAsRead],
  );

  const removeEmail = useCallback(
    async (id: string): Promise<boolean> => {
      if (
        deleteLock.current ||
        readLocks.current.has(`${session.current}:${id}`)
      )
        return false;
      deleteLock.current = true;
      const activeSession = session.current;
      update({ isMutating: true, error: null });
      try {
        await deleteEmail(apiBaseUrl, apiSecret, id);
        if (session.current !== activeSession) return false;
        needTotalRef.current = false;
        setState((prev) => ({
          ...prev,
          emails: prev.emails.filter((email) => email.id !== id),
          isLoadingList: true,
          totalEmails: prev.emails.some((email) => email.id === id)
            ? Math.max(0, prev.totalEmails - 1)
            : prev.totalEmails,
          selectedEmailId:
            prev.selectedEmailId === id ? null : prev.selectedEmailId,
          selectedEmailDetail:
            prev.selectedEmailId === id ? null : prev.selectedEmailDetail,
        }));
        openedEmail.current = null;
        setListVersion((version) => version + 1);
        return true;
      } catch (error) {
        if (session.current === activeSession) handleFailure(error);
        return false;
      } finally {
        deleteLock.current = false;
        if (session.current === activeSession) update({ isMutating: false });
      }
    },
    [apiBaseUrl, apiSecret, update, handleFailure],
  );

  const setAutoRefresh = useCallback((enabled: boolean) => {
    saveAutoRefresh(enabled);
    setState((prev) => ({ ...prev, autoRefresh: enabled }));
  }, []);

  const setDefaultDomain = useCallback(
    (domain: string) => {
      const normalized = normalizeDomain(domain);
      saveDefaultDomain(apiBaseUrl, normalized);
      setState((prev) => ({ ...prev, defaultDomain: normalized }));
    },
    [apiBaseUrl],
  );

  const addMailbox = useCallback(
    (rawAddress: string, label?: string): AddMailboxResult => {
      const address = rawAddress.trim().toLowerCase();
      if (!isValidBareEmail(address)) {
        return {
          ok: false,
          error: getMessages().errors.invalidMailboxEmail,
        };
      }
      const existing = state.savedMailboxes.find(
        (item) => item.address === address,
      );
      if (existing) {
        return { ok: true, mailbox: existing, existed: true };
      }
      const cleanLabel = label?.trim().slice(0, 64) || undefined;
      const mailbox: SavedMailbox = {
        id: crypto.randomUUID(),
        address,
        label: cleanLabel,
        createdAt: new Date().toISOString(),
      };
      const next = [...state.savedMailboxes, mailbox];
      saveMailboxes(apiBaseUrl, next);
      const { domain } = splitEmail(address);
      const nextDomain =
        state.defaultDomain || (domain ? normalizeDomain(domain) : "");
      if (!state.defaultDomain && nextDomain) {
        saveDefaultDomain(apiBaseUrl, nextDomain);
      }
      setState((prev) => ({
        ...prev,
        savedMailboxes: next,
        defaultDomain: prev.defaultDomain || nextDomain,
      }));
      return { ok: true, mailbox, existed: false };
    },
    [apiBaseUrl, state.savedMailboxes, state.defaultDomain],
  );

  const updateMailbox = useCallback(
    (
      id: string,
      patch: { label?: string; address?: string },
    ): UpdateMailboxResult => {
      const target = state.savedMailboxes.find((item) => item.id === id);
      if (!target)
        return { ok: false, error: getMessages().errors.mailboxNotFound };
      const nextAddress =
        patch.address !== undefined
          ? patch.address.trim().toLowerCase()
          : target.address;
      if (!isValidBareEmail(nextAddress)) {
        return { ok: false, error: getMessages().rail.invalidEmailError };
      }
      if (
        state.savedMailboxes.some(
          (item) => item.id !== id && item.address === nextAddress,
        )
      ) {
        return { ok: false, error: getMessages().errors.duplicateMailbox };
      }
      const nextLabel =
        patch.label !== undefined
          ? patch.label.trim().slice(0, 64) || undefined
          : target.label;
      const next = state.savedMailboxes.map((item) =>
        item.id === id
          ? { ...item, address: nextAddress, label: nextLabel }
          : item,
      );
      saveMailboxes(apiBaseUrl, next);
      setState((prev) => ({ ...prev, savedMailboxes: next }));
      return { ok: true };
    },
    [apiBaseUrl, state.savedMailboxes],
  );

  const removeMailbox = useCallback(
    (id: string) => {
      setState((prev) => {
        const next = prev.savedMailboxes.filter((item) => item.id !== id);
        saveMailboxes(prev.apiBaseUrl, next);
        return { ...prev, savedMailboxes: next };
      });
    },
    [],
  );

  return (
    <AppContext.Provider
      value={{
        ...state,
        login,
        logout,
        nextPage,
        prevPage,
        setFilters,
        selectEmail,
        refreshList,
        pollNewEmails,
        refreshDetail,
        markAsRead,
        markOpenedEmailRead,
        removeEmail,
        clearError,
        setAutoRefresh,
        addMailbox,
        updateMailbox,
        removeMailbox,
        setDefaultDomain,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}
