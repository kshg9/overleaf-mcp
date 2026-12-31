import InviteRequired from "../components/InviteRequired";

export function InviteRequiredPage() {
  const reason = new URLSearchParams(window.location.search).get("reason")?.trim();
  return <InviteRequired message={reason || undefined} />;
}
