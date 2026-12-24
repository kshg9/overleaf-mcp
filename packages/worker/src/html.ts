// HTML document rendering for the SolidJS client shell and server-rendered
// error pages. Response helpers and security headers live in responses.ts.

import { htmlResponse } from "./responses";

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

function renderFooter(sourceRepoUrl: string): string {
  return `<footer class="border-t border-outline">
  <div class="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-4 py-6 font-mono text-label text-dim md:px-6">
    <a class="transition-colors hover:text-ink" href="${escapeHtml(sourceRepoUrl)}">Source</a>
    <span>AGPL-3.0-or-later</span>
  </div>
</footer>`;
}

function renderDocument(options: {
  title: string;
  sourceRepoUrl: string;
  body: string;
}): string {
  return `<!doctype html>
<html lang="en" data-theme="minimal">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(options.title)}</title>
<link rel="icon" type="image/svg+xml" href="/icon.svg">
<link rel="stylesheet" href="/assets/app.css?v=4">
</head>
<body class="bg-surface text-ink antialiased">
${options.body}
${renderFooter(options.sourceRepoUrl)}
</body>
</html>`;
}

export function spaResponse(env: Env, title: string): Response {
  return htmlResponse(
    renderDocument({
      title,
      sourceRepoUrl: env.SOURCE_REPO_URL,
      body: `<div id="root"></div>
<noscript>
  <main class="mx-auto w-full max-w-4xl flex-1 px-4 py-10 md:px-6">
    <div class="rounded-md border border-outline bg-surface-low p-4 text-body text-muted">This page needs JavaScript. Enable it to use the console and OAuth consent pages.</div>
  </main>
</noscript>
<script type="module" src="/assets/app.js?v=4"></script>`,
    }),
  );
}

export function errorPage(
  env: Env,
  title: string,
  message: string,
  status = 400,
): Response {
  return htmlResponse(
    renderDocument({
      title,
      sourceRepoUrl: env.SOURCE_REPO_URL,
      body: `<main class="mx-auto w-full max-w-4xl flex-1 px-4 py-10 md:px-6">
  <div class="rounded-md border border-outline bg-surface-low p-6">
    <h1 class="font-display text-page-title font-medium tracking-tight">${escapeHtml(title)}</h1>
    <p class="mt-3 rounded border border-error-container bg-error-container px-4 py-3 text-body text-on-error-container">${escapeHtml(message)}</p>
    <a class="mt-6 inline-flex items-center rounded bg-primary px-4 py-2 text-button font-medium text-primary-content transition-colors hover:bg-ink" href="/">Return home</a>
  </div>
</main>`,
    }),
    status,
  );
}
