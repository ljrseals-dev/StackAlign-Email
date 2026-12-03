import { getDatabase } from "@storage/database";
import type { OutboxMutation } from "./types";

interface StoredMutation {
  id: string; accountId: string; objectId: string; type: string; payload: unknown;
  status: OutboxMutation["status"]; attempts: number; createdAt: number; nextAttemptAt: number; idempotencyKey: string;
  updatedAt?: number;
}

function toMutation(row: StoredMutation): OutboxMutation {
  return {
    ...row,
    type: row.type as OutboxMutation["type"],
    payload: (row.payload ?? {}) as Record<string, unknown>,
    baseState: null,
    optimisticState: {},
    updatedAt: row.updatedAt ?? row.createdAt,
    dependencies: [],
  };
}

export class Outbox {
  async enqueue(mutation: OutboxMutation): Promise<void> {
    const db = await getDatabase();
    await db.put("mutations", {
      id: mutation.id, accountId: mutation.accountId, objectId: mutation.objectId, type: mutation.type,
      payload: mutation.payload, createdAt: mutation.createdAt, nextAttemptAt: mutation.nextAttemptAt,
      idempotencyKey: mutation.idempotencyKey,
      status: "pending",
      attempts: 0
    });
  }

  async pending(accountId?: string): Promise<OutboxMutation[]> {
    const db = await getDatabase();
    const all = await db.getAllFromIndex("mutations", "by-status", "pending");
    return all
      .filter((item) => !accountId || item.accountId === accountId)
      .map(toMutation)
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  async updateStatus(id: string, status: OutboxMutation["status"]): Promise<void> {
    const db = await getDatabase();
    const current = await db.get("mutations", id);
    if (!current) throw new Error(`Outbox mutation not found: ${id}`);
    await db.put("mutations", Object.assign({ ...current, status }, { updatedAt: Date.now() }));
  }
}
