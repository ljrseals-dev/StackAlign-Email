export type MutationStatus = "pending" | "processing" | "confirmed" | "conflict" | "failed";
export type MutationType = "archive" | "delete" | "restore" | "move" | "mark-read" | "mark-unread" | "flag" | "unflag" | "send" | "save-draft" | "snooze";

export interface OutboxMutation {
  id: string;
  accountId: string;
  objectId: string;
  type: MutationType;
  payload: Record<string, unknown>;
  baseState: string | null;
  optimisticState: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
  attempts: number;
  nextAttemptAt: number;
  status: MutationStatus;
  dependencies: string[];
  idempotencyKey: string;
}
