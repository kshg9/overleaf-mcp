import { Alert } from "./ui/Alert";
import { Code, CodeBlock } from "./ui/Code";

const REFERENCE = [
  {
    step: "01",
    title: "Network Tab",
    meta: "F12",
    lines: ["overleaf.com/project", "DevTools → Network → Reload"],
  },
  {
    step: "02",
    title: "Doc Filter",
    meta: "200",
    lines: ["▶ project (document)", "Filter: Doc → Headers"],
  },
  {
    step: "03",
    title: "Request Headers",
    meta: "Copy",
    lines: ["Cookie: overleaf_session2=...", "Copy entire value after prefix"],
  },
];

export function CookieGuide() {
  const steps = [
    <>
      Open <Code>overleaf.com/project</Code> and sign in if needed.
    </>,
    <>
      Open DevTools (<kbd class="rounded border border-outline bg-surface-lowest px-1.5 py-0.5 text-label text-ink">F12</kbd>), select{" "}
      <span class="font-medium text-ink">Network</span>, and reload.
    </>,
    <>
      Click the <Code>project</Code> request, then{" "}
      <span class="font-medium text-ink">Headers → Request Headers</span>.
    </>,
    <>
      Copy the value after <Code>Cookie:</Code> (starts with <Code>overleaf_session2=</Code>).
    </>,
    <>Paste it below and validate. We check it against Overleaf and store it encrypted.</>,
  ];

  return (
    <div class="flex flex-col gap-6">
      <div class="flex flex-col gap-2">
        <h2 class="font-display text-card-title font-medium tracking-tight text-ink">
          How to get your Overleaf cookie
        </h2>
        <p class="max-w-prose text-pretty text-body text-muted">
          Overleaf has no third-party OAuth. Copy your existing browser session cookie; SSO, 2FA,
          and captcha stay on overleaf.com.
        </p>
      </div>

      <ol class="flex flex-col gap-4">
        {steps.map((step, index) => (
          <li class="flex items-start gap-4">
            <span class="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-outline bg-surface-lowest font-mono text-label tabular-nums text-ink">
              {String(index + 1).padStart(2, "0")}
            </span>
            <p class="text-pretty text-body leading-6 text-muted">{step}</p>
          </li>
        ))}
      </ol>

      <CodeBlock>
        {`Cookie: overleaf_session2=s%3A...; overleaf.sid=...
Paste the whole value after "Cookie:" (including overleaf_session2=).
Only copied the value from Application → Cookies? Paste it as-is; we add overleaf_session2= automatically.`}
      </CodeBlock>

      <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
        {REFERENCE.map((item) => (
          <div class="flex flex-col gap-2 rounded-md border border-outline bg-surface-lowest p-4">
            <div class="flex items-center justify-between border-b border-outline pb-1 font-mono text-label text-dim">
              <span>
                {item.step} · {item.title}
              </span>
              <span class="text-ink">{item.meta}</span>
            </div>
            <div class="flex flex-col gap-1 font-mono text-code text-muted">
              <span class={item.step === "02" ? "text-ink" : ""}>{item.lines[0]}</span>
              <span class="text-dim">{item.lines[1]}</span>
            </div>
          </div>
        ))}
      </div>

      <Alert variant="warning">
        <strong>Security:</strong> a session cookie grants full access to your Overleaf account
        (usually ~5 days). Only paste it here; disconnect in the console if it may have leaked.
      </Alert>
    </div>
  );
}
