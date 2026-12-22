import { describe, it, expect } from "vitest";
import { SessionContext, type ConnectionSummary, type SessionHooks } from "../src/session/context.js";
import { OverleafAuthError, OverleafNotConnectedError } from "../src/api/errors.js";
import type { Identity } from "../src/session/identity.js";

function hooks(overrides: Partial<SessionHooks> = {}): {
  hooks: SessionHooks;
  calls: { persisted: string[]; reauth: string[] };
} {
  const calls = { persisted: [] as string[], reauth: [] as string[] };
  const base: SessionHooks = {
    loadIdentity: async () => null,
    persistCookie: async (cookie) => {
      calls.persisted.push(cookie);
    },
    markNeedsReauth: async (reason) => {
      calls.reauth.push(reason);
    },
    connectionSummary: async () => ({ state: "none" }) as ConnectionSummary,
  };
  return { hooks: { ...base, ...overrides }, calls };
}

const identity: Identity = {
  baseUrl: "https://www.overleaf.com",
  cookie: "overleaf.sid=old",
  csrf: "csrf",
  userId: "u1",
  userEmail: "a@example.com",
};

describe("SessionContext isolation", () => {
  it("keeps doc caches separate per session", async () => {
    const a = new SessionContext(hooks().hooks);
    const b = new SessionContext(hooks().hooks);
    a.updateDoc("d1", "text-a", 3);
    expect(a.getCachedDoc("d1")).toEqual({ docId: "d1", text: "text-a", version: 3 });
    expect(b.getCachedDoc("d1")).toBeUndefined();
    a.dropDoc("d1");
    expect(a.getCachedDoc("d1")).toBeUndefined();
  });

  it("throws OverleafNotConnectedError when no credential is stored", async () => {
    const ctx = new SessionContext(hooks().hooks);
    await expect(ctx.getIdentity()).rejects.toBeInstanceOf(OverleafNotConnectedError);
  });

  it("caches the loaded identity per session", async () => {
    let loads = 0;
    const ctx = new SessionContext(
      hooks({
        loadIdentity: async () => {
          loads++;
          return identity;
        },
      }).hooks,
    );
    expect((await ctx.getIdentity()).userId).toBe("u1");
    expect((await ctx.getIdentity()).userId).toBe("u1");
    expect(loads).toBe(1);
  });

  it("persists rotated cookies and updates the cached identity", async () => {
    const { hooks: h, calls } = hooks({ loadIdentity: async () => ({ ...identity }) });
    const ctx = new SessionContext(h);
    await ctx.getIdentity();
    await ctx.captureSetCookie(new Headers({ "set-cookie": "overleaf.sid=fresh; path=/" }));
    expect(calls.persisted).toEqual(["overleaf.sid=fresh"]);
    expect((await ctx.getIdentity()).cookie).toBe("overleaf.sid=fresh");
  });

  it("authFailed marks needs_reauth once and clears session state", async () => {
    const { hooks: h, calls } = hooks({ loadIdentity: async () => ({ ...identity }) });
    const ctx = new SessionContext(h);
    await ctx.getIdentity();
    ctx.updateDoc("d1", "x", 1);
    await expect(ctx.authFailed(new OverleafAuthError("expired"))).rejects.toBeInstanceOf(OverleafAuthError);
    expect(calls.reauth).toEqual(["expired"]);
    expect(ctx.identity).toBeNull();
    expect(ctx.getCachedDoc("d1")).toBeUndefined();
    await expect(ctx.authFailed(new OverleafAuthError("again"))).rejects.toBeInstanceOf(OverleafAuthError);
    expect(calls.reauth).toEqual(["expired"]);
  });

  it("reset clears active project, cache, identity, and selector", async () => {
    const { hooks: h } = hooks({ loadIdentity: async () => ({ ...identity }) });
    const ctx = new SessionContext(h);
    await ctx.getIdentity();
    ctx.updateDoc("d1", "x", 1);
    ctx.active = {
      projectId: "p1",
      name: "P",
      project: {} as never,
      entities: [],
      trackChangesOnForMe: false,
    };
    const oldSelector = ctx.selector;
    ctx.reset();
    expect(ctx.getActiveProject()).toBeNull();
    expect(ctx.getCachedDoc("d1")).toBeUndefined();
    expect(ctx.identity).toBeNull();
    expect(ctx.selector).not.toBe(oldSelector);
  });
});
