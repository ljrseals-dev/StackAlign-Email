import { createContext, useContext, useMemo, type ReactNode } from "react";

/**
 * The single session boundary shared by Mail and Marketing Studio. No authentication service exists in this repository yet,
 * so the default session is the local, single-user workspace; nothing here persists credentials or tokens.
 * A deployment replaces `SessionPort` with one backed by HttpOnly-cookie auth.
 */
export interface WorkspaceSession { accountId: string; displayName: string; kind: "local" | "authenticated" }
export interface SessionPort { current(): WorkspaceSession }
export const localSession: SessionPort = { current: () => ({ accountId: "local", displayName: "Local workspace", kind: "local" }) };

const Ctx = createContext<WorkspaceSession>(localSession.current());
export function SessionProvider({ port = localSession, children }: { port?: SessionPort; children: ReactNode }) {
  const value = useMemo(() => port.current(), [port]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useWorkspaceSession = () => useContext(Ctx);
