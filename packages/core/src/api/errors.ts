export class OverleafAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OverleafAuthError";
  }
}

/** No Overleaf credential is stored for this account (never connected or disconnected). */
export class OverleafNotConnectedError extends Error {
  constructor(message = "No Overleaf account is connected for this user.") {
    super(message);
    this.name = "OverleafNotConnectedError";
  }
}

/** A transport/network failure reaching Overleaf. */
export class OverleafUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OverleafUnavailableError";
  }
}

export class OverleafApiError extends Error {
  readonly status: number;
  readonly body: string;
  constructor(status: number, body: string, hint?: string) {
    super(`Overleaf API error ${status}${hint ? ` (${hint})` : ""}: ${body.slice(0, 200)}`);
    this.name = "OverleafApiError";
    this.status = status;
    this.body = body;
  }
}

/**
 * Errors that must never be turned into a generic per-tool "failed" response:
 * the Worker maps them to explicit connection/reauth MCP errors.
 */
export function isSessionLevelError(err: unknown): boolean {
  return (
    err instanceof OverleafAuthError ||
    err instanceof OverleafNotConnectedError ||
    err instanceof OverleafUnavailableError
  );
}
