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
    fetchEmails(
      apiBaseUrl,
      apiSecret,
      currentPage,
      pageSize,
      filterToAddress,
      filterUnreadOnly,
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        const reconciled = data.items.map((email) => {
          const change = changedStatuses.current.get(email.id);
          return change && change.revision > revision
            ? { ...email, isRead: change.isRead }
            : email;
        });
        const emails = filterUnreadOnly
          ? reconciled.filter((email) => !email.isRead)
          : reconciled;
        const total = Math.max(
          0,
          data.total - (reconciled.length - emails.length),
        );
        const validPage = Math.max(1, Math.ceil(total / pageSize));
        setState((prev) => {
          if (currentPage > validPage)
            return { ...prev, currentPage: validPage, isLoadingList: true };
          const current = reconciled.find(
            (email) => email.id === prev.selectedEmailId,
          );
          return {
            ...prev,
            emails,
            totalEmails: total,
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
    update({ isLoadingList: true, error: null });
    setListVersion((version) => version + 1);
    setDetailVersion((version) => version + 1);
  }, [update]);
  const refreshDetail = useCallback(() => {
    update({ isLoadingDetail: true, detailError: null });
    setDetailVersion((version) => version + 1);
  }, [update]);
  const setPage = useCallback(
    (page: number) => {
      if (page === currentPage) return;
      openedEmail.current = null;
      setState((prev) =>
        page === prev.currentPage
          ? prev
          : {
              ...prev,
              currentPage: page,
              isLoadingList: true,
              selectedEmailId: null,
              selectedEmailDetail: null,
            },
      );
    },
    [currentPage],
  );
  const setFilters = useCallback(
    (address: string, unread: boolean) => {
      if (address === filterToAddress && unread === filterUnreadOnly) return;
      openedEmail.current = null;
      setState((prev) =>
        address === prev.filterToAddress && unread === prev.filterUnreadOnly
          ? prev
          : {
              ...prev,
              filterToAddress: address,
              filterUnreadOnly: unread,
              currentPage: 1,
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
        setState((prev) => {
          const removing =
            prev.filterUnreadOnly &&
            isRead &&
            prev.emails.some((email) => email.id === id);
          const emails = removing
            ? prev.emails.filter((email) => email.id !== id)
            : prev.emails.map((email) =>
                email.id === id ? { ...email, isRead } : email,
              );
          return {
            ...prev,
            emails,
            totalEmails: removing
              ? Math.max(0, prev.totalEmails - 1)
              : prev.totalEmails,
            selectedEmailDetail:
              prev.selectedEmailDetail?.id === id
                ? { ...prev.selectedEmailDetail, isRead }
                : prev.selectedEmailDetail,
          };
        });
        // Keep the reader open even when its message leaves the unread results.
        setListVersion((version) => version + 1);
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
        setPage,
        setFilters,
        selectEmail,
        refreshList,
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
