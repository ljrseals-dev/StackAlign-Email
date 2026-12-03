import { Suspense, lazy, useEffect, useState, type ComponentType } from "react";
import { BarChart3, Inbox, Megaphone, Route, Users, Workflow } from "lucide-react";
import { App as MailApp } from "../../web/src/app/App";
import { WORKSPACE_LABEL, WORKSPACES, hashFor, parseHash, type WorkspaceId } from "./nav";
import { useWorkspaceSession } from "./session";

/** Mail is the initial bundle and is imported eagerly. Every Marketing Studio surface is its own lazy chunk, fetched only when opened. */
const VIEWS: Record<Exclude<WorkspaceId, "mail">, ReturnType<typeof lazy<ComponentType>>> = {
  campaigns: lazy(() => import("./views/CampaignsView")),
  funnels: lazy(() => import("./views/FunnelsView")),
  audience: lazy(() => import("./views/AudienceView")),
  automation: lazy(() => import("./views/AutomationView")),
  analytics: lazy(() => import("./views/AnalyticsView")),
};
const ICONS = { mail: Inbox, campaigns: Megaphone, funnels: Route, audience: Users, automation: Workflow, analytics: BarChart3 } as const;

export function WorkspaceShell() {
  const [active, setActive] = useState<WorkspaceId>(() => parseHash(window.location.hash));
  const session = useWorkspaceSession();
  useEffect(() => {
    const onHash = () => setActive(parseHash(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const go = (id: WorkspaceId) => { window.location.hash = hashFor(id); setActive(id); };
  const View = active === "mail" ? null : VIEWS[active];

  return (
    <div className="workspace">
      <nav className="workspace-rail" aria-label="Workspace">
        <div className="workspace-brand" title="StackAlign Email">S</div>
        {WORKSPACES.map((id) => {
          const Icon = ICONS[id];
          return (
            <button key={id} type="button" className={`workspace-tab${id === active ? " active" : ""}`} aria-label={WORKSPACE_LABEL[id]} aria-current={id === active ? "page" : undefined} onClick={() => go(id)} title={WORKSPACE_LABEL[id]}>
              <Icon size={20} aria-hidden="true" /><span>{WORKSPACE_LABEL[id]}</span>
            </button>
          );
        })}
        <div className="workspace-spacer" />
        <div className="workspace-session" title={`${session.displayName} (${session.kind})`}>{session.kind === "local" ? "Local" : "Signed in"}</div>
      </nav>
      <div className="workspace-content">
        {active === "mail" ? <div className="workspace-mail"><MailApp /></div> : (
          <Suspense fallback={<div className="studio-loading" role="status">Loading {WORKSPACE_LABEL[active]}…</div>}>{View && <View />}</Suspense>
        )}
      </div>
    </div>
  );
}
