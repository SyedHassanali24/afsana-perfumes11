import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router-dom";
import AdminApp from "./App";
import "../index.css";
import "../styles/tokens.css";
import "../styles/luxury-v3.css";
import "../styles/purple-restore.css";
import "../styles/afsana-reference-storefront.css";
import "./pwa.css";

function registerAdminServiceWorker() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/admin-app/sw.js", { scope: "/admin-app/" })
      .catch(() => {
        // The admin remains fully usable online when service workers are unavailable.
      });
  }, { once: true });
}

registerAdminServiceWorker();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <HashRouter>
      <AdminApp />
    </HashRouter>
  </React.StrictMode>
);
