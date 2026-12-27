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
import { AppContext, type AppState } from "./context";

const initialState: AppState = {
  apiBaseUrl: "",
  apiSecret: "",
  isAuthenticated: false,
  emails: [],
  totalEmails: 0,
  currentPage: 1,
  pageSize: 20,
  hasMore: false,
  selectedEmailId: null,
  selectedEmailDetail: null,
  filterToAddress: "",
  filterUnreadOnly: false,
  isLoadingList: false,
  isLoadingDetail: false,
  isMutating: false,
  updatingReadIds: [],
  error: null,
  detailError: null,
  lastUpdated: null,
};
const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => {
    try {
      const apiBaseUrl = localStorage.getItem("tm_api_url") || "";
      const apiSecret = localStorage.getItem("tm_api_secret") || "";
      return {
        ...initialState,
        apiBaseUrl,
        apiSecret,
        isAuthenticated: !!(apiBaseUrl && apiSecret),
      };
    } catch {
      return initialState;
    }
  });
  const [listVersion, setListVersion] = useState(0);
  const [detailVersion, setDetailVersion] = useState(0);
  const session = useRef(0);
  const openedEmail = useRef<string | null>(null);
  const readLocks = useRef(new Set<string>());
  const deleteLock = useRef(false);
  const pollLock = useRef(false);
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
    emails,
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
    setState(initialState);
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
    setState({
      ...initialState,
      apiBaseUrl: cleanUrl,
      apiSecret: secret,
      isAuthenticated: true,
      isLoadingList: true,
    });
  }, []);
  const handleFailure = useCallback(
    (error: unknown) => {
      if (message(error) === "Unauthorized") {
        logout();
        update({
          error:
            "Your connection has expired or the API secret is incorrect. Please reconnect.",
        });
      } else update({ error: message(error) });
    },
    [logout, update],
  );

  useEffect(() => {
    if (!isAuthenticated) return;
    const controller = new AbortController();
    const revision = statusRevision.current;
    const cursor = currentPage === 1 ? null : (pageCursorsRef.current[currentPage - 1] ?? null);
    const wantTotal = currentPage === 1 && needTotalRef.current;

    fetchEmails(apiBaseUrl, apiSecret, {
      pageSize,
      cursor,
      toAddress: filterToAddress,
      unreadOnly: filterUnreadOnly,
      includeTotal: wantTotal,
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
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
            pageCursorsRef.current = pageCursorsRef.current.slice(0, currentPage - 1);
            return {
              ...prev,
              currentPage: currentPage - 1,
              isLoadingList: true,
              hasMore: false,
            };
          }
          const observedCount = (currentPage - 1) * pageSize + visibleEmails.length;
          let totalEmails: number;
          if (!serverHasMore) {
            totalEmails = observedCount;
          } else if (typeof data.total === "number") {
            totalEmails = Math.max(
              0,
              data.total - (reconciled.length - visibleEmails.length),
            );
          } else {
            totalEmails = Math.max(prev.totalEmails, observedCount + 1);
          }
          const current = reconciled.find(
            (email) => email.id === prev.selectedEmailId,
          );
          return {
            ...prev,
            emails: visibleEmails,
            totalEmails,
            hasMore: serverHasMore,
            isLoadingList: false,
            lastUpdated: new Date(),
            selectedEmailDetail:
              current && prev.selectedEmailDetail
                ? { ...prev.selectedEmailDetail, isRead: current.isRead }
                : prev.selectedEmailDetail,
          };
        });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        update({ isLoadingList: false });
        handleFailure(error);
      });
    return () => controller.abort();
  }, [
    apiBaseUrl,
    apiSecret,
    currentPage,
    pageSize,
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

  const pollNewEmails = useCallback(async () => {
    if (!isAuthenticated || isLoadingList || currentPage !== 1 || pollLock.current) {
      return;
    }
    if (emails.length === 0) {
      needTotalRef.current = true;
      setListVersion((version) => version + 1);
      return;
    }
    const activeSession = session.current;
    const latestTimestamp = emails[0].receivedAt;
    const existingIds = new Set(emails.map((email) => email.id));
    const snapshotAddress = filterToAddress;
    const snapshotUnread = filterUnreadOnly;
    pollLock.current = true;
    try {
      const probe = await fetchEmails(apiBaseUrl, apiSecret, {
        pageSize,
        toAddress: snapshotAddress,
        unreadOnly: snapshotUnread,
        since: latestTimestamp,
        includeTotal: false,
      });
      if (session.current !== activeSession) return;
      if (probe.items.length === 0) {
        update({ lastUpdated: new Date() });
        return;
      }
      if (probe.hasMore) {
        needTotalRef.current = true;
      } else {
        const added = probe.items.filter((item) => !existingIds.has(item.id)).length;
        if (added > 0) {
          needTotalRef.current = false;
          setState((prev) => {
            if (
              prev.currentPage !== 1 ||
              prev.filterToAddress !== snapshotAddress ||
              prev.filterUnreadOnly !== snapshotUnread
            ) {
              return prev;
            }
            return { ...prev, totalEmails: prev.totalEmails + added };
          });
        }
      }
      setState((prev) =>
        prev.currentPage === 1 &&
        prev.filterToAddress === snapshotAddress &&
        prev.filterUnreadOnly === snapshotUnread
          ? { ...prev, isLoadingList: true }
          : prev,
      );
      setListVersion((version) => version + 1);
    } catch (error) {
      if (session.current === activeSession) handleFailure(error);
    } finally {
      pollLock.current = false;
    }
  }, [
    isAuthenticated,
    isLoadingList,
    currentPage,
    emails,
    apiBaseUrl,
    apiSecret,
    pageSize,
    filterToAddress,
    filterUnreadOnly,
    update,
    handleFailure,
  ]);

  const refreshDetail = useCallback(() => {
    update({ isLoadingDetail: true, detailError: null });
    setDetailVersion((version) => version + 1);
  }, [update]);

  const nextPage = useCallback(() => {
    if (!hasMore || !nextCursorRef.current || isLoadingList) return;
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
    (address: string, unread: boolean) => {
      if (address === filterToAddress && unread === filterUnreadOnly) return;
      needTotalRef.current = true;
      pageCursorsRef.current = [null];
      nextCursorRef.current = null;
      openedEmail.current = null;
      setState((prev) =>
        address === prev.filterToAddress && unread === prev.filterUnreadOnly
          ? prev
          : {
              ...prev,
              filterToAddress: address,
              filterUnreadOnly: unread,
              currentPage: 1,
              hasMore: false,
              selectedEmailId: null,
              selectedEmailDetail: null,
              isLoadingList: true,
            },
      );
    },
    [filterToAddress, filterUnreadOnly],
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
      // Exactly once per opening: a manual switch back to unread stays unread.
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
      }}
    >
      {children}
    </AppContext.Provider>
  );
}
