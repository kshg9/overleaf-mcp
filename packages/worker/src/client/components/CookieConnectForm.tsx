import { createSignal, Show } from "solid-js";
import { apiPost, type ConnectionStatus } from "../api";
import { Button } from "./ui/Button";

export interface CookieConnectPreview {
  connection: ConnectionStatus;
  initialError?: string | null;
}

/**
 * Client-side sanity check mirroring the server's normalizeCookieInput:
 * empty, multi-line, oversized, or prefix-only values are caught inline.
 */
function validateCookieInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return "Paste your Overleaf cookie first.";
  if (/[\r\n]/.test(trimmed)) return "Cookie must be a single line. Paste only the Cookie header value.";
  if (trimmed.length > 16_384) return "Cookie is too large. Copy only the overleaf_session2 value.";
  const withoutPrefix = trimmed.replace(/^cookie\s*:/i, "").trim();
  if (!withoutPrefix) return "Paste the value after Cookie:, not just the header name.";
  return null;
}

export function CookieConnectForm(props: {
  onConnected: (connection: ConnectionStatus) => void;
  submitLabel?: string;
  preview?: CookieConnectPreview;
}) {
  const [cookie, setCookie] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(props.preview?.initialError ?? null);
  const [success, setSuccess] = createSignal<string | null>(null);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy()) return;
    setError(null);
    setSuccess(null);
    const validation = validateCookieInput(cookie());
    if (validation) {
      setError(validation);
      return;
    }
    if (props.preview) {
      setCookie("");
      setSuccess("Preview mode: connection simulated, nothing sent.");
      props.onConnected(props.preview.connection);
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
    <form class="flex flex-col gap-3" onSubmit={submit} novalidate>
      <label class="flex flex-col gap-2" for="cookie">
        <span class="text-meta leading-5 text-muted">Overleaf cookie request header</span>
        <textarea
          id="cookie"
          name="cookie"
          rows={3}
          required
          autocomplete="off"
          spellcheck={false}
          placeholder="overleaf_session2=s%3A...; overleaf.sid=..."
          value={cookie()}
          aria-invalid={error() ? "true" : undefined}
          aria-describedby={error() ? "cookie-error" : undefined}
          onInput={(event) => {
            setCookie(event.currentTarget.value);
            if (error()) setError(null);
            if (success()) setSuccess(null);
          }}
          class="craft-input min-h-[88px] resize-y px-3 py-2.5 font-mono text-meta leading-5"
        />
      </label>
      <Show when={error()}>
        {(message) => (
          <p id="cookie-error" role="alert" class="text-meta leading-5 text-error">
            {message()}
          </p>
        )}
      </Show>
      <Show when={success()}>
        {(message) => (
          <p role="status" class="text-meta leading-5 text-success">
            {message()}
          </p>
        )}
      </Show>
      <Button type="submit" loading={busy()} class="w-full">
        {props.submitLabel ?? "Connect Overleaf"}
      </Button>
    </form>
  );
}
