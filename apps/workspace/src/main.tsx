import React from "react";
import ReactDOM from "react-dom/client";
import { WorkspaceShell } from "./WorkspaceShell";
import { SessionProvider } from "./session";
import "../../web/src/styles/tokens.css";
import "../../web/src/styles/app.css";
import "./workspace.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><SessionProvider><WorkspaceShell /></SessionProvider></React.StrictMode>
);
