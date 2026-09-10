export interface Email {
  id: string;
  address: string;
  toAddress: string;
  sender: string;
  subject: string;
  receivedAt: string;
  isRead: boolean;
  textBody?: string | null;
  htmlBody?: string | null;
  verificationCode?: string | null;
  verificationLink?: string | null;
}

export interface EmailPage {
  items: Email[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
