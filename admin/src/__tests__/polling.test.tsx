import { useEffect, useRef } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppShell from "../components/AppShell";
import MessageListPane from "../components/MessageListPane";
import { useAppContext, type AppContextType } from "../context";
import { getMessages } from "../i18n";
import { AppProvider } from "../store";
import type { Email, EmailPage } from "../types";

const API_BASE = "https://mail.example.test";
const API_SECRET = "test-secret";

function makeEmail(index: number, overrides: Partial<Email> = {}): Email {
  const seconds = String(index % 60).padStart(2, "0");
  const minutes = String(Math.floor(index / 60) % 60).padStart(2, "0");
  return {
    id: `email-${index}`,
    address: `user${index}@example.test`,
    toAddress: `user${index}@example.test`,
    sender: `sender${index}@remote.test`,
    subject: `Subject ${index}`,
    receivedAt: `2026-01-01T00:${minutes}:${seconds}.000Z`,
    isRead: false,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makePage(items: Email[], overrides: Partial<EmailPage> = {}): EmailPage {
  return {
    items,
    total: items.length,
    page: 1,
    pageSize: 20,
    totalPages: items.length ? 1 : 0,
    hasMore: false,
    nextCursor: null,
    ...overrides,
  };
}

function getEmailRequests(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls
    .map(([input, init]) => ({
      url: new URL(String(input)),
      init: init as RequestInit | undefined,
    }))
    .filter(({ url }) => url.pathname === "/api/emails");
}

function seedAuthenticatedSession(autoRefresh = true) {
  localStorage.setItem("tm_api_url", API_BASE);
  localStorage.setItem("tm_api_secret", API_SECRET);
  localStorage.setItem("tm_auto_refresh", autoRefresh ? "1" : "0");
}

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function ContextObserver({
  onUpdate,
}: {
  onUpdate: (ctx: AppContextType) => void;
}) {
  const ctx = useAppContext();
  useEffect(() => {
    onUpdate(ctx);
  }, [ctx, onUpdate]);
  return null;
}

function ListHarness({
  onUpdate,
  onRender,
}: {
  onUpdate: (ctx: AppContextType) => void;
  onRender: () => void;
}) {
  const ctx = useAppContext();
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    onUpdate(ctx);
    onRender();
  });
  return (
    <MessageListPane
      scope={{ kind: "all" }}
      listRef={listRef}
      config={null}
      selectedSentId={null}
      sentRefreshKey={0}
      sentAcceptedNotice={false}
      onDismissSentNotice={() => {}}
      onScopeChange={() => {}}
      onOpenEmail={() => {}}
      onOpenSent={() => {}}
    />
  );
}

describe("Background polling stability and incremental since fetching", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    window.location.hash = "#mail";
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
  });

  it("keeps pollNewEmails callback identity stable and creates a single interval with zero teardowns across steady-state polls", async () => {
    vi.useFakeTimers();
    seedAuthenticatedSession(true);

    const initialEmails = [
      makeEmail(2, { receivedAt: "2026-01-01T00:02:00.000Z" }),
      makeEmail(1, { receivedAt: "2026-01-01T00:01:00.000Z" }),
    ];

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/mail/config") {
        return Promise.resolve(jsonResponse({ error: "Not found" }, 404));
      }
      if (url.pathname === "/api/emails") {
        if (url.searchParams.has("since")) {
          return Promise.resolve(
            jsonResponse(makePage([], { total: null, hasMore: false })),
          );
        }
        return Promise.resolve(jsonResponse(makePage(initialEmails)));
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");

    const pollRefs = new Set<() => void>();
    const state = { ctx: null as AppContextType | null };
    const onUpdate = (ctx: AppContextType) => {
      state.ctx = ctx;
      pollRefs.add(ctx.pollNewEmails);
    };

    const { unmount } = render(
      <AppProvider>
        <ContextObserver onUpdate={onUpdate} />
        <AppShell />
      </AppProvider>,
    );

    await flushMicrotasks();
    expect(state.ctx?.emails).toHaveLength(2);
    expect(state.ctx?.isLoadingList).toBe(false);

    const thirtySecondIntervalsBefore = setIntervalSpy.mock.calls.filter(
      ([, delay]) => delay === 30000,
    ).length;
    const clearCallsBefore = clearIntervalSpy.mock.calls.length;
    expect(thirtySecondIntervalsBefore).toBe(1);

    // Run 3 steady-state 30s idle poll cycles
    for (let cycle = 0; cycle < 3; cycle++) {
      await act(async () => {
        vi.advanceTimersByTime(30000);
      });
      await flushMicrotasks();
    }

    const thirtySecondIntervalsAfter = setIntervalSpy.mock.calls.filter(
      ([, delay]) => delay === 30000,
    ).length;
    const clearCallsAfter = clearIntervalSpy.mock.calls.length;

    expect(thirtySecondIntervalsAfter).toBe(1);
    expect(clearCallsAfter - clearCallsBefore).toBe(0);
    expect(pollRefs.size).toBe(1);

    const emailReqs = getEmailRequests(fetchMock);
    // 1 initial load + 3 incremental polls
    expect(emailReqs).toHaveLength(4);
    for (const pollReq of emailReqs.slice(1)) {
      expect(pollReq.url.searchParams.get("since")).toBe(
        "2026-01-01T00:02:00.000Z",
      );
      expect(pollReq.url.searchParams.get("includeTotal")).toBe("0");
    }

    unmount();
  });

  it("performs zero state updates and zero MessageListPane re-renders on idle polls while keeping controls enabled", async () => {
    seedAuthenticatedSession(true);

    const initialEmails = [
      makeEmail(2, { receivedAt: "2026-01-01T00:02:00.000Z" }),
      makeEmail(1, { receivedAt: "2026-01-01T00:01:00.000Z" }),
    ];

    let resolveIdlePoll: ((res: Response) => void) | null = null;
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/emails") {
        if (url.searchParams.has("since")) {
          return new Promise<Response>((resolve) => {
            resolveIdlePoll = resolve;
          });
        }
        return Promise.resolve(
          jsonResponse(
            makePage(initialEmails, {
              total: 25,
              hasMore: true,
              nextCursor: "c1",
            }),
          ),
        );
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    let renderCount = 0;
    const state = { ctx: null as AppContextType | null };

    render(
      <AppProvider>
        <ListHarness
          onUpdate={(ctx) => {
            state.ctx = ctx;
          }}
          onRender={() => {
            renderCount++;
          }}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(state.ctx?.emails).toHaveLength(2);
      expect(state.ctx?.isLoadingList).toBe(false);
    });

    const rendersAfterLoad = renderCount;
    const t = getMessages();

    // Start background poll
    act(() => {
      state.ctx?.pollNewEmails();
    });

    // While in flight: zero re-renders, isLoadingList stays false, buttons stay enabled, no updating text
    expect(renderCount).toBe(rendersAfterLoad);
    expect(state.ctx?.isLoadingList).toBe(false);
    expect(screen.queryByText(t.list.updating)).toBeNull();
    expect(
      (screen.getByLabelText(t.list.refreshAria) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(
      (screen.getByLabelText(t.list.nextPage) as HTMLButtonElement).disabled,
    ).toBe(false);

    // Resolve with empty items
    await act(async () => {
      resolveIdlePoll?.(
        jsonResponse(makePage([], { total: null, hasMore: false })),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    // Still zero re-renders after idle poll completes
    expect(renderCount).toBe(rendersAfterLoad);
    expect(state.ctx?.isLoadingList).toBe(false);
  });

  it("prepends new emails in descending order, deduplicates, updates metadata, and resets page-1 cursor on overflow", async () => {
    seedAuthenticatedSession(true);

    // 20 emails on page 1 (newest is email-20 at 00:00:20, oldest is email-1 at 00:00:01)
    const initialEmails = Array.from({ length: 20 }, (_, i) =>
      makeEmail(20 - i, {
        toAddress: `inbox${20 - i}@example.test`,
      }),
    );

    const newOlder = makeEmail(21, {
      receivedAt: "2026-01-01T00:05:00.000Z",
      toAddress: "new-a@example.test",
    });
    const newNewer = makeEmail(22, {
      receivedAt: "2026-01-01T00:06:00.000Z",
      toAddress: "new-b@example.test",
    });
    const duplicateExisting = makeEmail(20, {
      toAddress: "inbox20@example.test",
    });

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/emails") {
        if (url.searchParams.has("since")) {
          // Intentionally return out-of-order + a duplicate ID
          return Promise.resolve(
            jsonResponse(
              makePage([newOlder, duplicateExisting, newNewer], {
                total: null,
                hasMore: false,
              }),
            ),
          );
        }
        if (url.searchParams.get("page") === "2") {
          return Promise.resolve(
            jsonResponse(
              makePage([makeEmail(2), makeEmail(1)], {
                total: null,
                page: 2,
                hasMore: false,
              }),
            ),
          );
        }
        return Promise.resolve(
          jsonResponse(
            makePage(initialEmails, {
              total: 25,
              hasMore: true,
              nextCursor: "cursor-after-email-1",
            }),
          ),
        );
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const state = { ctx: null as AppContextType | null };

    render(
      <AppProvider>
        <ContextObserver
          onUpdate={(ctx) => {
            state.ctx = ctx;
          }}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(state.ctx?.emails).toHaveLength(20);
      expect(state.ctx?.isLoadingList).toBe(false);
    });
    const initialLastUpdated = state.ctx?.lastUpdated;

    await act(async () => {
      state.ctx?.pollNewEmails();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(state.ctx?.emails[0]?.id).toBe("email-22");
    });

    // Descending order, deduplicated, trimmed to pageSize (20)
    expect(state.ctx?.emails).toHaveLength(20);
    expect(state.ctx?.emails[0].id).toBe("email-22");
    expect(state.ctx?.emails[1].id).toBe("email-21");
    expect(state.ctx?.emails[2].id).toBe("email-20");
    expect(state.ctx?.emails[19].id).toBe("email-3");
    expect(new Set(state.ctx?.emails.map((e) => e.id)).size).toBe(20);

    // Metadata updated
    expect(state.ctx?.totalEmails).toBe(27);
    expect(state.ctx?.hasMore).toBe(true);
    expect(state.ctx?.lastUpdated).not.toBe(initialLastUpdated);
    expect(state.ctx?.discoveredAddresses).toContain("new-a@example.test");
    expect(state.ctx?.discoveredAddresses).toContain("new-b@example.test");

    // Navigating to page 2 must NOT send stale cursor-after-email-1; must fall back to page=2
    act(() => {
      state.ctx?.nextPage();
    });

    await waitFor(() => {
      expect(state.ctx?.currentPage).toBe(2);
      expect(state.ctx?.isLoadingList).toBe(false);
    });

    const page2Req = getEmailRequests(fetchMock).at(-1)!;
    expect(page2Req.url.searchParams.get("cursor")).toBeNull();
    expect(page2Req.url.searchParams.get("page")).toBe("2");
  });

  it("caps discoveredAddresses at 50 entries during incremental polls", async () => {
    seedAuthenticatedSession(true);

    const initial49 = Array.from({ length: 49 }, (_, i) =>
      makeEmail(i + 1, {
        toAddress: `addr${i + 1}@example.test`,
        receivedAt: `2026-01-01T00:00:${String(i).padStart(2, "0")}.000Z`,
      }),
    );

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/emails") {
        if (url.searchParams.has("since")) {
          return Promise.resolve(
            jsonResponse(
              makePage(
                [
                  makeEmail(101, {
                    toAddress: "extra1@example.test",
                    receivedAt: "2026-01-01T01:00:00.000Z",
                  }),
                  makeEmail(102, {
                    toAddress: "extra2@example.test",
                    receivedAt: "2026-01-01T01:01:00.000Z",
                  }),
                ],
                { total: null, hasMore: false },
              ),
            ),
          );
        }
        return Promise.resolve(jsonResponse(makePage(initial49)));
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const state = { ctx: null as AppContextType | null };

    render(
      <AppProvider>
        <ContextObserver
          onUpdate={(ctx) => {
            state.ctx = ctx;
          }}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(state.ctx?.discoveredAddresses).toHaveLength(49);
    });

    await act(async () => {
      state.ctx?.pollNewEmails();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(state.ctx?.discoveredAddresses).toHaveLength(50);
    });
    expect(state.ctx?.discoveredAddresses).toContain("extra1@example.test");
    expect(state.ctx?.discoveredAddresses).not.toContain("extra2@example.test");
  });

  it("falls back to a silent page-1 query without since when the filtered list is empty", async () => {
    seedAuthenticatedSession(true);

    let pollCount = 0;
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/emails") {
        pollCount++;
        if (pollCount === 1) {
          return Promise.resolve(jsonResponse(makePage([])));
        }
        if (pollCount === 2) {
          return Promise.resolve(
            jsonResponse(
              makePage(
                [makeEmail(1, { receivedAt: "2026-01-01T00:10:00.000Z" })],
                { total: 1, hasMore: false },
              ),
            ),
          );
        }
        return Promise.resolve(
          jsonResponse(makePage([], { total: null, hasMore: false })),
        );
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const state = { ctx: null as AppContextType | null };

    render(
      <AppProvider>
        <ContextObserver
          onUpdate={(ctx) => {
            state.ctx = ctx;
          }}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(state.ctx?.isLoadingList).toBe(false);
      expect(state.ctx?.emails).toHaveLength(0);
    });

    // Poll while empty -> omits since
    await act(async () => {
      state.ctx?.pollNewEmails();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(state.ctx?.emails).toHaveLength(1);
    });

    const reqsAfterFirstPoll = getEmailRequests(fetchMock);
    expect(reqsAfterFirstPoll[1].url.searchParams.get("since")).toBeNull();
    expect(reqsAfterFirstPoll[1].url.searchParams.get("includeTotal")).toBe("0");

    // Next poll now includes since watermark
    await act(async () => {
      state.ctx?.pollNewEmails();
      await Promise.resolve();
      await Promise.resolve();
    });

    const reqsAfterSecondPoll = getEmailRequests(fetchMock);
    expect(reqsAfterSecondPoll[2].url.searchParams.get("since")).toBe(
      "2026-01-01T00:10:00.000Z",
    );
  });

  it("prevents overlapping polls and aborts in-flight poll on filter change, manual refresh, logout, and unmount", async () => {
    seedAuthenticatedSession(true);

    const initialEmails = [
      makeEmail(1, { receivedAt: "2026-01-01T00:01:00.000Z" }),
    ];
    let pendingSignal: AbortSignal | undefined;
    let resolvePendingPoll: ((res: Response) => void) | null = null;

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/emails") {
        if (url.searchParams.has("since")) {
          pendingSignal = init?.signal ?? undefined;
          return new Promise<Response>((resolve) => {
            resolvePendingPoll = resolve;
          });
        }
        return Promise.resolve(jsonResponse(makePage(initialEmails)));
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const state = { ctx: null as AppContextType | null };

    const { unmount } = render(
      <AppProvider>
        <ContextObserver
          onUpdate={(ctx) => {
            state.ctx = ctx;
          }}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(state.ctx?.emails).toHaveLength(1);
      expect(state.ctx?.isLoadingList).toBe(false);
    });

    // Call pollNewEmails twice synchronously -> only 1 in-flight request
    act(() => {
      state.ctx?.pollNewEmails();
      state.ctx?.pollNewEmails();
    });
    expect(
      getEmailRequests(fetchMock).filter((r) => r.url.searchParams.has("since")),
    ).toHaveLength(1);
    expect(pendingSignal?.aborted).toBe(false);

    // Filter change aborts the in-flight poll
    act(() => {
      state.ctx?.setFilters({ unreadOnly: true });
    });
    expect(pendingSignal?.aborted).toBe(true);

    // Late resolution of aborted poll must NOT overwrite list state
    await act(async () => {
      resolvePendingPoll?.(
        jsonResponse(
          makePage([
            makeEmail(999, { receivedAt: "2026-01-01T09:00:00.000Z" }),
          ]),
        ),
      );
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(state.ctx?.isLoadingList).toBe(false);
    });
    expect(state.ctx?.emails.some((e) => e.id === "email-999")).toBe(false);

    // Start another poll, then trigger manual refresh -> aborts poll and sends includeTotal=1 without since
    act(() => {
      state.ctx?.pollNewEmails();
    });
    expect(pendingSignal?.aborted).toBe(false);
    const refreshSignal = pendingSignal;

    act(() => {
      state.ctx?.refreshList();
    });
    expect(refreshSignal?.aborted).toBe(true);

    await waitFor(() => {
      expect(state.ctx?.isLoadingList).toBe(false);
    });
    const manualRefreshReq = getEmailRequests(fetchMock).at(-1)!;
    expect(manualRefreshReq.url.searchParams.get("since")).toBeNull();
    expect(manualRefreshReq.url.searchParams.get("includeTotal")).toBe("1");

    // Start another poll, then logout -> aborts poll
    act(() => {
      state.ctx?.pollNewEmails();
    });
    const logoutSignal = pendingSignal;
    expect(logoutSignal?.aborted).toBe(false);
    act(() => {
      state.ctx?.logout();
    });
    expect(logoutSignal?.aborted).toBe(true);
    expect(state.ctx?.isAuthenticated).toBe(false);

    // Log back in, start a poll, then unmount -> aborts poll
    act(() => {
      state.ctx?.login(API_BASE, API_SECRET);
    });
    await waitFor(() => {
      expect(state.ctx?.isAuthenticated).toBe(true);
      expect(state.ctx?.isLoadingList).toBe(false);
    });
    act(() => {
      state.ctx?.pollNewEmails();
    });
    const unmountSignal = pendingSignal;
    expect(unmountSignal?.aborted).toBe(false);
    unmount();
    expect(unmountSignal?.aborted).toBe(true);
  });

  it("logs out with session expired error when background poll returns 401", async () => {
    seedAuthenticatedSession(true);

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname === "/api/emails") {
        if (url.searchParams.has("since")) {
          return Promise.resolve(jsonResponse({ error: "Unauthorized" }, 401));
        }
        return Promise.resolve(jsonResponse(makePage([makeEmail(1)])));
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const state = { ctx: null as AppContextType | null };

    render(
      <AppProvider>
        <ContextObserver
          onUpdate={(ctx) => {
            state.ctx = ctx;
          }}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(state.ctx?.emails).toHaveLength(1);
      expect(state.ctx?.isLoadingList).toBe(false);
    });

    await act(async () => {
      state.ctx?.pollNewEmails();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(state.ctx?.isAuthenticated).toBe(false);
      expect(state.ctx?.error).toBe(getMessages().errors.sessionExpired);
    });
  });

  it("reconciles pending changedStatuses when a background poll returns an email marked read in flight", async () => {
    seedAuthenticatedSession(true);

    const initialEmails = [
      makeEmail(1, { receivedAt: "2026-01-01T00:01:00.000Z", isRead: false }),
    ];
    let resolvePoll: ((res: Response) => void) | null = null;

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/status") && init?.method === "PATCH") {
        return Promise.resolve(jsonResponse({ ok: true }));
      }
      if (url.pathname === "/api/emails") {
        if (url.searchParams.has("since")) {
          return new Promise<Response>((resolve) => {
            resolvePoll = resolve;
          });
        }
        return Promise.resolve(jsonResponse(makePage(initialEmails)));
      }
      return Promise.resolve(jsonResponse({}, 404));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const state = { ctx: null as AppContextType | null };

    render(
      <AppProvider>
        <ContextObserver
          onUpdate={(ctx) => {
            state.ctx = ctx;
          }}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(state.ctx?.emails).toHaveLength(1);
      expect(state.ctx?.isLoadingList).toBe(false);
    });

    // Enable unreadOnly filter and wait for reload
    act(() => {
      state.ctx?.setFilters({ unreadOnly: true });
    });
    await waitFor(() => {
      expect(state.ctx?.isLoadingList).toBe(false);
      expect(state.ctx?.filterUnreadOnly).toBe(true);
    });

    // Start background poll
    act(() => {
      state.ctx?.pollNewEmails();
    });

    // While poll is in flight, mark incoming email-2 as read
    await act(async () => {
      await state.ctx?.markAsRead("email-2", true);
    });

    // Poll resolves with email-2 (isRead: false) and email-3 (isRead: false)
    await act(async () => {
      resolvePoll?.(
        jsonResponse(
          makePage(
            [
              makeEmail(3, {
                receivedAt: "2026-01-01T00:03:00.000Z",
                isRead: false,
              }),
              makeEmail(2, {
                receivedAt: "2026-01-01T00:02:00.000Z",
                isRead: false,
              }),
            ],
            { total: null, hasMore: false },
          ),
        ),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(state.ctx?.emails.some((e) => e.id === "email-3")).toBe(true);
    });
    // email-2 was reconciled to isRead: true and filtered out under unreadOnly
    expect(state.ctx?.emails.some((e) => e.id === "email-2")).toBe(false);
  });
});
