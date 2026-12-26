import type {
  Email,
  EmailPage,
  MailConfig,
  OutgoingMessage,
  SentPage,
} from "./types";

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

export async function mailConfig(
  baseUrl: string,
  secret: string,
  signal: AbortSignal,
): Promise<MailConfig | null> {
  const response = await fetch(`${baseUrl}/api/mail/config`, {
    headers: { Authorization: `Bearer ${secret}` },
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  if (response.status === 404) return null; // Older, receive-only Worker
  if (!response.ok) throw new Error("Check mail settings on the Worker.");
  const config: MailConfig = await response.json();
  return config.senders.length ? config : null;
}

export async function sendMail(
  baseUrl: string,
  secret: string,
  message: OutgoingMessage,
  key: string,
) {
  const response = await fetch(`${baseUrl}/api/send`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(25000),
  });
  if (response.status === 401) return { error: "Check your sending secret." };
  return response.json() as Promise<{ status?: string; error?: string }>;
}

export async function sentPage(
  baseUrl: string,
  secret: string,
  page: number,
  signal: AbortSignal,
): Promise<SentPage> {
  return (
    await request(baseUrl, secret, `/api/sent?page=${page}`, { signal })
  ).json();
}

export async function sentDetail(
  baseUrl: string,
  secret: string,
  id: string,
  signal: AbortSignal,
): Promise<OutgoingMessage> {
  const res = await request(
    baseUrl,
    secret,
    `/api/sent/${encodeURIComponent(id)}`,
    { signal },
  );
  return (await res.json()).message;
}
