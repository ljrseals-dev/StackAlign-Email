import { getJson, plainText, type CommunityConnector, type IdentityResolver } from "./types";
import type { CommunityEvent } from "../types";

export interface DiscourseOptions {
  baseUrl: string;
  /** Scoped API key or user API key; the caller supplies the secret from a secret manager. */
  apiKey: string; apiUsername: string;
  fetchImpl?: typeof fetch; identities?: IdentityResolver;
}

interface Topic { id: number; title: string; slug: string; created_at: string; last_posted_at?: string; posts_count: number; last_poster_username?: string; category_id?: number }
interface LatestResponse { topic_list?: { topics?: Topic[] }; users?: Array<{ id: number; username: string }> }

/** Read topics as `community_event`s and post replies. Posting requires a key scoped to posts:create. */
export class DiscourseConnector implements CommunityConnector {
  readonly platform = "discourse" as const;
  private readonly base: URL; private readonly fetcher: typeof fetch;
  constructor(private readonly o: DiscourseOptions) {
    this.base = new URL(o.baseUrl); if (this.base.protocol !== "https:") throw new Error("Discourse base URL must be HTTPS");
    if (!o.apiKey.trim() || !o.apiUsername.trim()) throw new Error("Discourse API key and username are required");
    this.fetcher = o.fetchImpl ?? fetch;
  }
  private headers() { return { "api-key": this.o.apiKey, "api-username": this.o.apiUsername }; }

  /** The cursor is the ISO time of the newest topic activity already seen. */
  async poll(cursor?: string): Promise<{ events: CommunityEvent[]; nextCursor?: string }> {
    const r = await getJson<LatestResponse>(this.fetcher, new URL("/latest.json?order=activity", this.base), this.headers());
    const since = cursor ? Date.parse(cursor) : 0; const events: CommunityEvent[] = []; let newest = since;
    for (const t of r.topic_list?.topics ?? []) {
      const at = Date.parse(t.last_posted_at ?? t.created_at); if (!(at > since)) continue;
      newest = Math.max(newest, at);
      const isNew = t.posts_count <= 1; const author = t.last_poster_username ?? "unknown";
      events.push({ id: `discourse:${t.id}:${t.last_posted_at ?? t.created_at}`, kind: "community_event", platform: "discourse", action: isNew ? "post" : "reply", occurredAt: new Date(at).toISOString(), url: new URL(`/t/${encodeURIComponent(t.slug)}/${t.id}`, this.base).toString(), author, title: plainText(t.title, 300), contactId: await this.o.identities?.resolve("discourse", author) });
    }
    return { events: events.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)), nextCursor: newest ? new Date(newest).toISOString() : cursor };
  }

  async reply(topicId: number, markdown: string): Promise<{ postId: number }> {
    if (!markdown.trim()) throw new Error("Reply body is required");
    const res = await this.fetcher(new URL("/posts.json", this.base), { method: "POST", redirect: "error", headers: { ...this.headers(), "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ topic_id: topicId, raw: markdown }) });
    if (!res.ok) throw new Error(`Discourse responded ${res.status}`);
    const body = (await res.json()) as { id?: number };
    if (typeof body.id !== "number") throw new Error("Discourse did not return a post id");
    return { postId: body.id };
  }
}
