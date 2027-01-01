import { render } from "@solidjs/web";
import { createRouter } from "@solidjs/router";
import "@kitlangton/rolling-number/styles.css";
import "./index.css";
import { AdminInvitesPage } from "./pages/AdminInvitesPage";
import { AuthorizePage } from "./pages/AuthorizePage";
import { ConnectPage } from "./pages/ConnectPage";
import { ConsolePage } from "./pages/ConsolePage";
import { HomePage } from "./pages/HomePage";
import { InviteRequiredPage } from "./pages/InviteRequiredPage";
import { LabLoader } from "./lab/LabLoader";
import { LoginPage } from "./pages/LoginPage";
import { NotFoundPage } from "./pages/NotFoundPage";

const routes = [
  { path: "/", component: HomePage },
  { path: "/login", component: LoginPage },
  { path: "/console", component: ConsolePage },
  { path: "/console/connect", component: ConnectPage },
  { path: "/admin", component: AdminInvitesPage },
  { path: "/admin/invites", component: AdminInvitesPage },
  { path: "/authorize", component: AuthorizePage },
  { path: "/invite-required", component: InviteRequiredPage },
  { path: "*404", component: NotFoundPage },
];

if (__OVERLEAF_LAB__) {
  routes.splice(routes.length - 1, 0, { path: "/lab", component: LabLoader });
}

const Router = createRouter({ routes });

const root = document.getElementById("root");
if (root) {
  render(() => <Router />, root);
}
