export interface Logger {
  debug(msg: string, extra?: unknown): void;
  info(msg: string, extra?: unknown): void;
  warn(msg: string, extra?: unknown): void;
  error(msg: string, extra?: unknown): void;
}

type Level = "debug" | "info" | "warn" | "error";

function format(level: Level, msg: string, extra?: unknown): string {
  if (extra === undefined) return `[overleaf-mcp ${level}] ${msg}`;
  const suffix = typeof extra === "string" ? extra : safeJson(extra);
  return `[overleaf-mcp ${level}] ${msg} ${suffix}`;
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

const consoleSink: Logger = {
  debug: (m, e) => console.debug(format("debug", m, e)),
  info: (m, e) => console.log(format("info", m, e)),
  warn: (m, e) => console.warn(format("warn", m, e)),
  error: (m, e) => console.error(format("error", m, e)),
};

let sink: Logger = consoleSink;

export function setLogger(next: Logger | null): void {
  sink = next ?? consoleSink;
}

export const logger: Logger = {
  debug: (m, e) => sink.debug(m, e),
  info: (m, e) => sink.info(m, e),
  warn: (m, e) => sink.warn(m, e),
  error: (m, e) => sink.error(m, e),
};
