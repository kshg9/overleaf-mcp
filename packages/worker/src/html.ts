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
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1024 1024'%3E%3Cpath d='M200 0H824C934 0 1024 90 1024 200V824C1024 934 934 1024 824 1024H200C90 1024 0 934 0 824V200C0 90 90 0 200 0Z' fill='%230d1117'/%3E%3Cpath d='M200 4H824C932 4 1020 92 1020 200V824C1020 932 932 1020 824 1020H200C92 1020 4 932 4 824V200C4 92 92 4 200 4Z' fill='none' stroke='%232a303a' stroke-width='8'/%3E%3Cg fill='%23e8ecf4'%3E%3Cpath fill-rule='evenodd' d='M150 328H368V732H150ZM224 402V658H294V402Z'/%3E%3Cpath d='M432 328H798V625H724V402H652V625H578V402H506V732H432Z'/%3E%3C/g%3E%3Crect x='696' y='658' width='176' height='74' fill='%232bc48f'/%3E%3C/svg%3E">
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
