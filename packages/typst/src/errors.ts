// Typst-specific errors, mirroring the Overleaf engine's session-level error
// split so the Worker can map auth / missing-connection failures to explicit
// MCP error codes.

export class TypstAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TypstAuthError";
  }
}

/** No Typst credential is stored for this account (never connected or disconnected). */
export class TypstNotConnectedError extends Error {
  constructor(message = "No typst.app account is connected for this user.") {
    super(message);
    this.name = "TypstNotConnectedError";
  }
}

/** A transport/network failure reaching typst.app. */
export class TypstUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TypstUnavailableError";
  }
}

/** Non-auth API failure returned by typst.app (REST or GraphQL). */
export class TypstApiError extends Error {
  readonly status: number;
  readonly codes: string[];
  readonly body: string;

  constructor(status: number, codes: string[], message: string, body = "") {
    super(message);
    this.name = "TypstApiError";
    this.status = status;
    this.codes = codes;
    this.body = body;
  }
}

export function isTypstSessionLevelError(err: unknown): boolean {
  return (
    err instanceof TypstAuthError ||
    err instanceof TypstNotConnectedError ||
    err instanceof TypstUnavailableError
  );
}
