import { createSignal } from "solid-js";
import { apiPost, type ConnectionStatus } from "../api";
import { Alert } from "./ui/Alert";
import { Button } from "./ui/Button";
import { Field, Textarea } from "./ui/Field";

export function CookieConnectForm(props: {
  onConnected: (connection: ConnectionStatus) => void;
  submitLabel?: string;
}) {
  const [cookie, setCookie] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [success, setSuccess] = createSignal<string | null>(null);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy()) return;
    setError(null);
    setSuccess(null);
    if (!cookie().trim()) {
      setError("Paste a Cookie header first.");
      return;
    }
    setBusy(true);
    try {
      const result = await apiPost<{ ok: true; connection: ConnectionStatus }>(
        "/api/connect/manual",
        { cookie: cookie() },
      );
      setCookie("");
      setSuccess(
        result.connection.email
          ? `Connected to Overleaf as ${result.connection.email}.`
          : "Connected to Overleaf.",
      );
      props.onConnected(result.connection);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The Overleaf cookie could not be validated.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form class="flex flex-col gap-4" onSubmit={submit}>
      {error() && <Alert variant="error">{error()}</Alert>}
      {success() && <Alert variant="success">{success()}</Alert>}
      <Field label="Overleaf Cookie request header" for="cookie">
        <Textarea
          id="cookie"
          name="cookie"
          rows={4}
          required
          autocomplete="off"
          spellcheck={false}
          placeholder="overleaf_session2=s%3A...; overleaf.sid=..."
          value={cookie()}
          onInput={(event) => setCookie(event.currentTarget.value)}
        />
      </Field>
      <div class="flex justify-end">
        <Button type="submit" loading={busy()} class="w-full sm:w-auto">
          {props.submitLabel ?? "Validate and save cookie"}
        </Button>
      </div>
    </form>
  );
}
