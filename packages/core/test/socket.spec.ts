import { describe, it, expect } from "vitest";
import { OverleafSocket, type RawSocket } from "../src/api/socket.js";
import { OverleafApiError, OverleafAuthError, OverleafUnavailableError } from "../src/api/errors.js";
import type { Identity } from "../src/session/identity.js";
import type { FetchLike } from "../src/util/fetch.js";

const BASE_URL = "https://overleaf.test";

const BASE_IDENTITY: Identity = {
  baseUrl: BASE_URL,
  cookie: "overleaf.sid=abc; GCLB=stale",
  csrf: "csrf-token",
  userId: "user-1",
  userEmail: "user@example.com",
};

class FakeRawSocket implements RawSocket {
  readyState = 1;
  accepted = false;
  sent: string[] = [];
  private handlers = new Map<string, Array<(event: { data?: unknown; code?: number; reason?: string }) => void>>();

  constructor(private readonly onAccept?: (ws: FakeRawSocket) => void) {}

  accept(): void {
    this.accepted = true;
    if (this.onAccept) {
      queueMicrotask(() => this.onAccept!(this));
    }
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.readyState = 3;
    this.dispatch("close", { code: code ?? 1000, reason: reason ?? "" });
  }

  addEventListener(
    type: string,
    listener: (event: { data?: unknown; code?: number; reason?: string }) => void,
  ): void {
    const arr = this.handlers.get(type) ?? [];
    arr.push(listener);
    this.handlers.set(type, arr);
  }

  dispatch(type: string, event: { data?: unknown; code?: number; reason?: string }): void {
    for (const h of [...(this.handlers.get(type) ?? [])]) {
      h(event);
    }
  }
}

function makeUpgradeResponse(socket: RawSocket): Response {
  const res = new Response(null, { status: 200 });
  Object.defineProperty(res, "webSocket", { value: socket });
  return res;
}

describe("OverleafSocket.connect", () => {
  it("uses https:// with Upgrade: websocket and overrides stale GCLB cookie", async () => {
    const calls: Array<{ url: string; headers: Headers }> = [];
    const fakeWs = new FakeRawSocket((ws) => {
      ws.dispatch("message", {
        data: `5:::{"name":"joinProjectResponse","args":[{"publicId":"pub1","project":{"_id":"proj1","name":"Test","rootFolder":[]},"permissionsLevel":"owner","protocolVersion":2}]}`,
      });
    });
    const fetch: FetchLike = async (url, init) => {
      const headers = new Headers(init?.headers);
      calls.push({ url, headers });
      if (url.includes("/socket.io/1/?")) {
        const hsHeaders = new Headers();
        hsHeaders.append("set-cookie", "GCLB=fresh-pin; path=/; HttpOnly");
        return new Response("sid123:60:60:websocket,xhr-polling", { status: 200, headers: hsHeaders });
      }
      return makeUpgradeResponse(fakeWs);
    };

    const socket = new OverleafSocket("proj1", BASE_IDENTITY, { fetch });
    await socket.connect(1_000);

    expect(calls).toHaveLength(2);
    expect(calls[1]!.url).toBe(`${BASE_URL}/socket.io/1/websocket/sid123`);
    expect(calls[1]!.headers.get("upgrade")).toBe("websocket");
    expect(calls[1]!.headers.get("cookie")).toBe("overleaf.sid=abc; GCLB=fresh-pin");
    expect(fakeWs.accepted).toBe(true);
    expect(socket.joinedProject?.name).toBe("Test");
    socket.disconnect();
  });

  it("includes HTTP status and body snippet when upgrade response has no webSocket", async () => {
    const fetch: FetchLike = async (url) => {
      if (url.includes("/socket.io/1/?")) {
        return new Response("sid123:60:60:websocket", { status: 200 });
      }
      return new Response("bad gateway from backend", { status: 502 });
    };

    const socket = new OverleafSocket("proj1", BASE_IDENTITY, { fetch });
    await expect(socket.connect(1_000)).rejects.toThrow(OverleafApiError);
    await expect(socket.connect(1_000)).rejects.toThrow(/HTTP 502: bad gateway from backend/);
  });

  it("rejects immediately if the socket closes before joinProjectResponse", async () => {
    const fakeWs = new FakeRawSocket((ws) => ws.close(1006, "backend dropped"));
    const fetch: FetchLike = async (url) => {
      if (url.includes("/socket.io/1/?")) {
        return new Response("sid123:60:60:websocket", { status: 200 });
      }
      return makeUpgradeResponse(fakeWs);
    };

    const socket = new OverleafSocket("proj1", BASE_IDENTITY, { fetch });
    await expect(socket.connect(5_000)).rejects.toThrow(/socket closed \(1006\) backend dropped/);
  });

  it("rejects immediately with OverleafAuthError on a type-7 error frame during connect", async () => {
    const fakeWs = new FakeRawSocket((ws) => ws.dispatch("message", { data: "7:::not authorized" }));
    const fetch: FetchLike = async (url) => {
      if (url.includes("/socket.io/1/?")) {
        return new Response("sid123:60:60:websocket", { status: 200 });
      }
      return makeUpgradeResponse(fakeWs);
    };

    const socket = new OverleafSocket("proj1", BASE_IDENTITY, { fetch });
    await expect(socket.connect(5_000)).rejects.toThrow(OverleafAuthError);
  });

  it("classifies 5xx handshake failures as OverleafUnavailableError instead of auth expiry", async () => {
    const fetch: FetchLike = async () => new Response("upstream timeout", { status: 503 });
    const socket = new OverleafSocket("proj1", BASE_IDENTITY, { fetch });
    await expect(socket.connect(1_000)).rejects.toThrow(OverleafUnavailableError);
  });

  it("propagates OverleafUnavailableError from upgrade fetch and classifies 401/403 as auth expiry", async () => {
    const fetchUnavailable: FetchLike = async (url) => {
      if (url.includes("/socket.io/1/?")) {
        return new Response("sid123:60:60:websocket", { status: 200 });
      }
      throw new OverleafUnavailableError("Could not reach Overleaf: network reset");
    };
    await expect(new OverleafSocket("proj1", BASE_IDENTITY, { fetch: fetchUnavailable }).connect(1_000)).rejects.toThrow(
      OverleafUnavailableError,
    );

    const fetchRejected: FetchLike = async (url) => {
      if (url.includes("/socket.io/1/?")) {
        return new Response("sid123:60:60:websocket", { status: 200 });
      }
      return new Response("unauthorized", { status: 401 });
    };
    await expect(new OverleafSocket("proj1", BASE_IDENTITY, { fetch: fetchRejected }).connect(1_000)).rejects.toThrow(
      OverleafAuthError,
    );
  });
});
