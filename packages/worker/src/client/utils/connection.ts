import type { ConnectionStatus } from "../api";

export function connectionLabel(connection: ConnectionStatus | null | undefined): string {
  if (connection?.state === "connected") return connection.email ?? "Connected";
  if (connection?.state === "needs_reauth") return "Session expired";
  return "Not connected";
}

/** Placeholder connection used by lab and embedded previews. */
export function previewConnection(email = "ada@university.edu"): ConnectionStatus {
  return {
    state: "connected",
    baseUrl: "https://www.overleaf.com",
    overleafUserId: "preview",
    email,
    savedAt: "2026-12-31T09:20:00.000Z",
  };
}
