import React from "react";
import ReactDOM from "react-dom/client";
import { migrateLegacyDatabases } from "@storage/migrate-legacy";
import { WorkspaceShell } from "./WorkspaceShell";
import { SessionProvider } from "./session";
import "../../web/src/styles/tokens.css";
import "../../web/src/styles/app.css";
import "./workspace.css";

// Move any pre-rebrand (aegis-*) local data before any code opens its databases.
void migrateLegacyDatabases().finally(() => {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode><SessionProvider><WorkspaceShell /></SessionProvider></React.StrictMode>
  );
});
