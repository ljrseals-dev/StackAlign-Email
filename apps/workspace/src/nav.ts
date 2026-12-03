export const WORKSPACES = ["mail", "campaigns", "funnels", "audience", "automation", "analytics"] as const;
export type WorkspaceId = (typeof WORKSPACES)[number];
export const WORKSPACE_LABEL: Record<WorkspaceId, string> = { mail: "Mail", campaigns: "Campaigns", funnels: "Funnels", audience: "Audience", automation: "Automation", analytics: "Analytics" };

/** `#/campaigns` style hash routing keeps the static client deployable on any host without server rewrites. */
export function parseHash(hash: string): WorkspaceId {
  const id = hash.replace(/^#\/?/, "").split("/")[0] as WorkspaceId;
  return (WORKSPACES as readonly string[]).includes(id) ? id : "mail";
}
export const hashFor = (id: WorkspaceId) => `#/${id}`;
