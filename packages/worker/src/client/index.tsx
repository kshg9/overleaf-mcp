import { render } from "@solidjs/web";
import { createRouter } from "@solidjs/router";
import "./index.css";
import { AdminInvitesPage } from "./pages/AdminInvitesPage";
import { AuthorizePage } from "./pages/AuthorizePage";
import { ConnectPage } from "./pages/ConnectPage";
import { ConsolePage } from "./pages/ConsolePage";
import { HomePage } from "./pages/HomePage";
import { LoginPage } from "./pages/LoginPage";
import { NotFoundPage } from "./pages/NotFoundPage";

const Router = createRouter({
  routes: [
    { path: "/", component: HomePage },
    { path: "/login", component: LoginPage },
    { path: "/console", component: ConsolePage },
    { path: "/console/connect", component: ConnectPage },
    { path: "/admin", component: AdminInvitesPage },
    { path: "/admin/invites", component: AdminInvitesPage },
    { path: "/authorize", component: AuthorizePage },
    { path: "*404", component: NotFoundPage },
  ],
});

const root = document.getElementById("root");
if (root) {
  render(() => <Router />, root);
}
