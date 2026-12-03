import { getJson, type CommunityConnector, type IdentityResolver } from "./types";
import type { CommunityEvent } from "../types";

export interface RedditOptions {
  /** OAuth2 bearer token (read, history, privatemessages scopes for mentions). The caller owns refresh. */
  accessToken: string;
  /** Reddit requires a unique descriptive User-Agent, e.g. "web:stackalign-marketing:v1 (by /u/your-account)". */
  userAgent: string;
  subreddit?: string;
  /** Monitor username mentions in the authenticated account's inbox. */
  monitorMentions?: boolean;
  fetchImpl?: typeof fetch; identities?: IdentityResolver;
}

interface Listing<T> { data?: { children?: Array<{ kind: string; data: T }> } }
interface Post { name: string; title?: string; selftext?: string; author: string; created_utc: number; permalink: string; body?: string }

/** Read-only: no posting, voting, or messaging. Uses oauth.reddit.com with a bearer token. */
export class RedditConnector implements CommunityConnector {
  readonly platform = "reddit" as const;
  private readonly fetcher: typeof fetch;
  constructor(private readonly o: RedditOptions) {
    if (!o.accessToken.trim()) throw new Error("Reddit access token is required");
    if (!o.userAgent.trim()) throw new Error("Reddit requires a descriptive User-Agent");
    if (!o.subreddit && !o.monitorMentions) throw new Error("Configure a subreddit or mention monitoring");
    if (o.subreddit && !/^[A-Za-z0-9_]{2,21}$/.test(o.subreddit)) throw new Error("Invalid subreddit name");
    this.fetcher = o.fetchImpl ?? fetch;
  }
  private headers() { return { authorization: `Bearer ${this.o.accessToken}`, "user-agent": this.o.userAgent }; }

  /** The cursor is the newest `created_utc` (seconds) already seen. */
  async poll(cursor?: string): Promise<{ events: CommunityEvent[]; nextCursor?: string }> {
    const since = cursor ? Number(cursor) : 0; if (!Number.isFinite(since) || since < 0) throw new Error("Invalid Reddit cursor");
    const out: CommunityEvent[] = []; let newest = since;
    const collect = async (path: string, action: CommunityEvent["action"]) => {
      const listing = await getJson<Listing<Post>>(this.fetcher, new URL(`https://oauth.reddit.com${path}`), this.headers());
      for (const c of listing.data?.children ?? []) {
        const d = c.data; if (!(d.created_utc > since)) continue;
        newest = Math.max(newest, d.created_utc);
        out.push({ id: `reddit:${d.name}`, kind: "community_event", platform: "reddit", action, occurredAt: new Date(d.created_utc * 1000).toISOString(), url: `https://www.reddit.com${d.permalink}`, author: d.author, title: d.title, body: (d.selftext ?? d.body ?? "").slice(0, 1000), contactId: await this.o.identities?.resolve("reddit", d.author) });
      }
    };
    if (this.o.subreddit) await collect(`/r/${this.o.subreddit}/new?limit=50`, "post");
    if (this.o.monitorMentions) await collect(`/message/mentions?limit=50`, "mention");
    return { events: out.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)), nextCursor: newest ? String(newest) : cursor };
  }
}
