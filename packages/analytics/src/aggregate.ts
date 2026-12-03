import { campaignPerformance } from "./metrics";
import type { EventStore } from "./types";

/**
 * Fetch-API handler for the server aggregate endpoint (GET ?from=&to=). Mount behind the workspace's authentication;
 * `authorize` must return true for the caller or the request is refused. Returns aggregates only, never raw contact events.
 */
export function createAggregateHandler(store: EventStore, authorize: (request: Request) => boolean | Promise<boolean>) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
    if (!(await authorize(request))) return new Response("Unauthorized", { status: 401 });
    const url = new URL(request.url);
    const events = await store.query({ from: url.searchParams.get("from") ?? undefined, to: url.searchParams.get("to") ?? undefined });
    return Response.json({ campaigns: campaignPerformance(events) }, { headers: { "cache-control": "no-store" } });
  };
}
