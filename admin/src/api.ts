import type { Email, EmailPage } from "./types";

async function request(
  baseUrl: string,
  secret: string,
  path: string,
  options: RequestInit = {},
) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    signal: options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(20000)])
      : AbortSignal.timeout(20000),
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    },
  });
  if (!res.ok) {
    if (res.status === 401) throw new Error("Unauthorized");
    if (res.status === 404)
      throw new Error(
        "This message is no longer available. Refresh your inbox to update the list.",
      );
    throw new Error(
      `The server couldn’t complete this request (${res.status}). Please try again.`,
    );
  }
  return res;
}

export async function fetchEmails(
  baseUrl: string,
  secret: string,
  page: number,
  pageSize: number,
  toAddress?: string,
  unreadOnly?: boolean,
  signal?: AbortSignal,
): Promise<EmailPage> {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
  });
  if (toAddress) params.set("to_address", toAddress);
  if (unreadOnly) params.set("unread", "1");
  return (
    await request(baseUrl, secret, `/api/emails?${params}`, { signal })
  ).json();
}

export async function getEmailDetail(
  baseUrl: string,
  secret: string,
  id: string,
  signal?: AbortSignal,
): Promise<Email> {
  return (
    await request(baseUrl, secret, `/api/emails/${encodeURIComponent(id)}`, {
      signal,
    })
  ).json();
}

export async function updateEmailStatus(
  baseUrl: string,
  secret: string,
  id: string,
  isRead: boolean,
) {
  await request(
    baseUrl,
    secret,
    `/api/emails/${encodeURIComponent(id)}/status`,
    { method: "PATCH", body: JSON.stringify({ isRead }) },
  );
}

export async function deleteEmail(baseUrl: string, secret: string, id: string) {
  await request(baseUrl, secret, `/api/emails/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
