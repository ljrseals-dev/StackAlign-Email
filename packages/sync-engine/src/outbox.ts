import { getDatabase } from "@storage/database";
import type { OutboxMutation } from "./types";

export class Outbox {
  async enqueue(mutation: OutboxMutation): Promise<void> {
    const db = await getDatabase();
    await db.put("mutations", {
      ...mutation,
      status: "pending",
      attempts: 0
    });
  }

  async pending(accountId?: string): Promise<OutboxMutation[]> {
    const db = await getDatabase();
    const all = await db.getAllFromIndex("mutations", "by-status", "pending");
    return all
      .filter((item) => !accountId || item.accountId === accountId)
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  async updateStatus(id: string, status: OutboxMutation["status"]): Promise<void> {
    const db = await getDatabase();
    const current = await db.get("mutations", id);
    if (!current) throw new Error(`Outbox mutation not found: ${id}`);
    await db.put("mutations", { ...current, status, updatedAt: Date.now() });
  }
}
