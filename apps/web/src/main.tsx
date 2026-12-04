import React from "react";
import ReactDOM from "react-dom/client";
import { migrateLegacyDatabases } from "@storage/migrate-legacy";
import { App } from "./app/App";
import "./styles/tokens.css";
import "./styles/app.css";

void migrateLegacyDatabases().finally(() => {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
});
