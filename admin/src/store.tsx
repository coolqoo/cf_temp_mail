import {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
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
  AppActionsContext,
  AuthContext,
  EmailDetailContext,
  EmailListContext,
  MailboxesContext,
  type AddMailboxResult,
  type AppActionsContextType,
  type AppState,
  type AuthContextType,
  type EmailDetailContextType,
  type EmailFilters,
  type EmailListContextType,
  type MailboxesContextType,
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
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);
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
    filterAddress,
    filterToAddress,
    filterUnreadOnly,
    selectedEmailId,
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
              current &&
              prev.selectedEmailDetail &&
              current.isRead !== prev.selectedEmailDetail.isRead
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
    needTotalRef.current = stateRef.current.currentPage === 1;
    update({ isLoadingList: true, error: null });
    setListVersion((version) => version + 1);
  }, [update]);

  const pollNewEmails = useCallback(() => {
    const current = stateRef.current;
    if (
      !current.isAuthenticated ||
      current.isLoadingList ||
      current.currentPage !== 1
    )
      return;
    needTotalRef.current = false;
    update({ isLoadingList: true });
    setListVersion((version) => version + 1);
  }, [update]);

  const refreshDetail = useCallback(() => {
    update({ isLoadingDetail: true, detailError: null });
    setDetailVersion((version) => version + 1);
  }, [update]);

  const nextPage = useCallback(() => {
    const current = stateRef.current;
    if (!current.hasMore || current.isLoadingList) return;
    needTotalRef.current = false;
    openedEmail.current = null;
    pageCursorsRef.current = [
      ...pageCursorsRef.current.slice(0, current.currentPage),
      nextCursorRef.current,
    ];
    setState((prev) => ({
      ...prev,
      currentPage: prev.currentPage + 1,
      isLoadingList: true,
      selectedEmailId: null,
      selectedEmailDetail: null,
    }));
  }, []);

  const prevPage = useCallback(() => {
    const current = stateRef.current;
    if (current.currentPage <= 1 || current.isLoadingList) return;
    needTotalRef.current = false;
    openedEmail.current = null;
    setState((prev) => ({
      ...prev,
      currentPage: Math.max(1, prev.currentPage - 1),
      isLoadingList: true,
      selectedEmailId: null,
      selectedEmailDetail: null,
    }));
  }, []);

  const setFilters = useCallback((next: EmailFilters) => {
    const current = stateRef.current;
    const address = (next.address ?? current.filterAddress)
      .trim()
      .toLowerCase();
    const toAddress = (next.toAddress ?? current.filterToAddress).trim();
    const unreadOnly = next.unreadOnly ?? current.filterUnreadOnly;
    if (
      address === current.filterAddress &&
      toAddress === current.filterToAddress &&
      unreadOnly === current.filterUnreadOnly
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
  }, []);

  const markAsRead = useCallback(
    async (id: string, isRead: boolean): Promise<boolean> => {
      const activeSession = session.current;
      const lockKey = `${activeSession}:${id}`;
      if (readLocks.current.has(lockKey)) return false;
      readLocks.current.add(lockKey);
      const { apiBaseUrl: baseUrl, apiSecret: secret } = stateRef.current;
      setState((prev) => ({
        ...prev,
        updatingReadIds: [...prev.updatingReadIds, id],
      }));
      try {
        await updateEmailStatus(baseUrl, secret, id, isRead);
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
              prev.selectedEmailDetail?.id === id &&
              prev.selectedEmailDetail.isRead !== isRead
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
    [handleFailure],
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
      const { apiBaseUrl: baseUrl, apiSecret: secret } = stateRef.current;
      update({ isMutating: true, error: null });
      try {
        await deleteEmail(baseUrl, secret, id);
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
    [update, handleFailure],
  );

  const setAutoRefresh = useCallback((enabled: boolean) => {
    saveAutoRefresh(enabled);
    setState((prev) => ({ ...prev, autoRefresh: enabled }));
  }, []);

  const setDefaultDomain = useCallback((domain: string) => {
    const normalized = normalizeDomain(domain);
    saveDefaultDomain(stateRef.current.apiBaseUrl, normalized);
    setState((prev) => ({ ...prev, defaultDomain: normalized }));
  }, []);

  const addMailbox = useCallback(
    (rawAddress: string, label?: string): AddMailboxResult => {
      const address = rawAddress.trim().toLowerCase();
      if (!isValidBareEmail(address)) {
        return {
          ok: false,
          error: getMessages().errors.invalidMailboxEmail,
        };
      }
      const current = stateRef.current;
      const existing = current.savedMailboxes.find(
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
      const next = [...current.savedMailboxes, mailbox];
      saveMailboxes(current.apiBaseUrl, next);
      const { domain } = splitEmail(address);
      const nextDomain =
        current.defaultDomain || (domain ? normalizeDomain(domain) : "");
      if (!current.defaultDomain && nextDomain) {
        saveDefaultDomain(current.apiBaseUrl, nextDomain);
      }
      stateRef.current = {
        ...current,
        savedMailboxes: next,
        defaultDomain: current.defaultDomain || nextDomain,
      };
      setState((prev) => ({
        ...prev,
        savedMailboxes: next,
        defaultDomain: prev.defaultDomain || nextDomain,
      }));
      return { ok: true, mailbox, existed: false };
    },
    [],
  );

  const updateMailbox = useCallback(
    (
      id: string,
      patch: { label?: string; address?: string },
    ): UpdateMailboxResult => {
      const current = stateRef.current;
      const target = current.savedMailboxes.find((item) => item.id === id);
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
        current.savedMailboxes.some(
          (item) => item.id !== id && item.address === nextAddress,
        )
      ) {
        return { ok: false, error: getMessages().errors.duplicateMailbox };
      }
      const nextLabel =
        patch.label !== undefined
          ? patch.label.trim().slice(0, 64) || undefined
          : target.label;
      const next = current.savedMailboxes.map((item) =>
        item.id === id
          ? { ...item, address: nextAddress, label: nextLabel }
          : item,
      );
      saveMailboxes(current.apiBaseUrl, next);
      stateRef.current = { ...current, savedMailboxes: next };
      setState((prev) => ({ ...prev, savedMailboxes: next }));
      return { ok: true };
    },
    [],
  );

  const removeMailbox = useCallback((id: string) => {
    setState((prev) => {
      const next = prev.savedMailboxes.filter((item) => item.id !== id);
      saveMailboxes(prev.apiBaseUrl, next);
      return { ...prev, savedMailboxes: next };
    });
  }, []);

  const authValue = useMemo<AuthContextType>(
    () => ({
      apiBaseUrl: state.apiBaseUrl,
      apiSecret: state.apiSecret,
      isAuthenticated: state.isAuthenticated,
    }),
    [state.apiBaseUrl, state.apiSecret, state.isAuthenticated],
  );

  const mailboxesValue = useMemo<MailboxesContextType>(
    () => ({
      autoRefresh: state.autoRefresh,
      savedMailboxes: state.savedMailboxes,
      defaultDomain: state.defaultDomain,
      discoveredAddresses: state.discoveredAddresses,
    }),
    [
      state.autoRefresh,
      state.savedMailboxes,
      state.defaultDomain,
      state.discoveredAddresses,
    ],
  );

  const emailListValue = useMemo<EmailListContextType>(
    () => ({
      emails: state.emails,
      totalEmails: state.totalEmails,
      totalEmailsEstimated: state.totalEmailsEstimated,
      currentPage: state.currentPage,
      pageSize: state.pageSize,
      hasMore: state.hasMore,
      filterAddress: state.filterAddress,
      filterToAddress: state.filterToAddress,
      filterUnreadOnly: state.filterUnreadOnly,
      isLoadingList: state.isLoadingList,
      error: state.error,
      lastUpdated: state.lastUpdated,
    }),
    [
      state.emails,
      state.totalEmails,
      state.totalEmailsEstimated,
      state.currentPage,
      state.pageSize,
      state.hasMore,
      state.filterAddress,
      state.filterToAddress,
      state.filterUnreadOnly,
      state.isLoadingList,
      state.error,
      state.lastUpdated,
    ],
  );

  const emailDetailValue = useMemo<EmailDetailContextType>(
    () => ({
      selectedEmailId: state.selectedEmailId,
      selectedEmailDetail: state.selectedEmailDetail,
      isLoadingDetail: state.isLoadingDetail,
      detailError: state.detailError,
      isMutating: state.isMutating,
      updatingReadIds: state.updatingReadIds,
    }),
    [
      state.selectedEmailId,
      state.selectedEmailDetail,
      state.isLoadingDetail,
      state.detailError,
      state.isMutating,
      state.updatingReadIds,
    ],
  );

  const actionsValue = useMemo<AppActionsContextType>(
    () => ({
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
    }),
    [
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
    ],
  );

  return (
    <AppActionsContext.Provider value={actionsValue}>
      <AuthContext.Provider value={authValue}>
        <MailboxesContext.Provider value={mailboxesValue}>
          <EmailListContext.Provider value={emailListValue}>
            <EmailDetailContext.Provider value={emailDetailValue}>
              {children}
            </EmailDetailContext.Provider>
          </EmailListContext.Provider>
        </MailboxesContext.Provider>
      </AuthContext.Provider>
    </AppActionsContext.Provider>
  );
}
