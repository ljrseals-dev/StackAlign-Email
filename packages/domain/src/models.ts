export interface EmailAddress { name?: string; email: string }
export interface Email {
  id: string;
  threadId: string;
  mailboxIds: Record<string, boolean>;
  keywords: Record<string, boolean>;
  from: EmailAddress[];
  to: EmailAddress[];
  cc?: EmailAddress[];
  subject: string;
  receivedAt: string;
  preview?: string;
  htmlBody?: string;
  textBody?: string;
  hasAttachment?: boolean;
}
export interface Mailbox {
  id: string; name: string; role?: string; totalEmails: number; unreadEmails: number;
}
export interface Account { id: string; displayName: string; email: string; sessionUrl: string }
export interface SyncState { accountId: string; emailState: string; updatedAt: number }
export interface EmailChangesPage {
  oldState: string;
  newState: string;
  hasMoreChanges: boolean;
  created: string[];
  updated: string[];
  destroyed: string[];
}
