import { Code, CodeBlock } from "./ui/Code";

export function CookieGuide() {
  const steps = [
    <>
      Open <Code>overleaf.com/project</Code> and sign in if needed.
    </>,
    <>
      Open DevTools (<kbd class="rounded border border-outline bg-surface-low px-1 py-0.5 font-mono text-micro text-muted">F12</kbd>),
      select <span class="font-medium text-ink">Network</span>, and reload.
    </>,
    <>
      Click the <Code>project</Code> request, then{" "}
      <span class="font-medium text-ink">Headers → Request Headers</span>.
    </>,
    <>
      Copy the value after <Code>Cookie:</Code> (starts with <Code>overleaf_session2=</Code>).
    </>,
    <>Paste it above and validate. We check it against Overleaf and store it encrypted.</>,
  ];

  return (
    <div class="flex flex-col gap-4">
      <p class="text-pretty text-meta leading-5 text-muted">
        Overleaf has no third-party OAuth. Copy your existing browser session cookie; SSO, 2FA, and
        captcha stay on overleaf.com.
      </p>
      <ol class="flex flex-col gap-2.5">
        {steps.map((step, index) => (
          <li class="flex items-start gap-3">
            <span class="mt-0.5 w-5 shrink-0 font-mono text-micro leading-5 text-dim tabular-nums">
              {String(index + 1).padStart(2, "0")}
            </span>
            <span class="text-pretty text-meta leading-5 text-muted">{step}</span>
          </li>
        ))}
      </ol>
      <CodeBlock class="p-3 text-micro leading-5">
        {`Cookie: overleaf_session2=s%3A...; overleaf.sid=...
Paste the whole value after "Cookie:".
Only copied the value from Application -> Cookies? Paste it as-is;
we add overleaf_session2= automatically.`}
      </CodeBlock>
      <p class="text-pretty text-meta leading-5 text-dim">
        A session cookie grants full access to your Overleaf account (usually ~5 days). Only paste
        it here; disconnect in the console if it may have leaked.
      </p>
    </div>
  );
}
