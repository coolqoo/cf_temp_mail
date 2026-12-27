import type {
  Email,
  EmailPage,
  MailConfig,
  MailSettings,
  MailSettingsPayload,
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

export interface FetchEmailsParams {
  pageSize: number;
  page?: number;
  cursor?: string | null;
  toAddress?: string;
  unreadOnly?: boolean;
  since?: string;
  includeTotal?: boolean;
  signal?: AbortSignal;
}

export async function fetchEmails(
  baseUrl: string,
  secret: string,
  {
    pageSize,
    page = 1,
    cursor,
    toAddress,
    unreadOnly,
    since,
    includeTotal = false,
    signal,
  }: FetchEmailsParams,
): Promise<EmailPage> {
  const params = new URLSearchParams({
    pageSize: String(pageSize),
    includeTotal: includeTotal ? "1" : "0",
  });
  if (cursor) params.set("cursor", cursor);
  else if (page > 1) params.set("page", String(page));
  if (toAddress) params.set("to_address", toAddress);
  if (unreadOnly) params.set("unread", "1");
  if (since) params.set("since", since);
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
  cursor: string | null,
  signal: AbortSignal,
  page = 1,
): Promise<SentPage> {
  const query = cursor
    ? `?cursor=${encodeURIComponent(cursor)}`
    : page > 1 ? `?page=${page}` : "";
  const res = await fetch(`${baseUrl}/api/sent${query}`, {
    headers: { Authorization: `Bearer ${secret}` },
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
  });
  if (res.status === 403 || res.status === 404) {
    throw new Error("Sent history is not available on this Worker. Upgrade the Worker and apply its migrations.");
  }
  if (!res.ok) throw new Error("Couldn’t load sent messages.");
  return res.json();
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

async function settingsError(response: Response): Promise<string> {
  if (response.status === 401) return "Unauthorized";
  if (response.status === 404) {
    return "Outbound settings API not found. Deploy the latest Worker first.";
  }
  try {
    const data = (await response.json()) as { error?: unknown };
    if (typeof data?.error === "string" && data.error) return data.error;
  } catch {
    /* Fall through to generic status message. */
  }
  return `The server couldn’t complete this request (${response.status}). Please try again.`;
}

export async function getMailSettings(
  baseUrl: string,
  secret: string,
  signal: AbortSignal,
): Promise<MailSettings> {
  const res = await fetch(`${baseUrl}/api/mail/settings`, {
    headers: { Authorization: `Bearer ${secret}` },
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  if (!res.ok) throw new Error(await settingsError(res));
  return res.json();
}

export class MailSettingsConflict extends Error {}

export async function saveMailSettings(
  baseUrl: string,
  secret: string,
  payload: MailSettingsPayload,
): Promise<MailSettings> {
  const res = await fetch(`${baseUrl}/api/mail/settings`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 409) throw new MailSettingsConflict(await settingsError(res));
  if (!res.ok) throw new Error(await settingsError(res));
  return res.json();
}
