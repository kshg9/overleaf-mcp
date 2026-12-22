import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { withProjectLock } from "../src/tools/project.js";
import type { SessionContext } from "../src/session/context.js";
import { SerialQueue } from "../src/util/lock.js";

const tick = () => new Promise((r) => setTimeout(r, 5));

function fakeCtx(): SessionContext {
  const queue = new SerialQueue();
  return {
    withLock: <T>(fn: () => Promise<T>) => queue.run(fn),
  } as unknown as SessionContext;
}

describe("withProjectLock", () => {
  it("runs project-scoped calls one at a time, in order", async () => {
    const ctx = fakeCtx();
    const log: string[] = [];
    const call = (name: string) => withProjectLock(ctx, async () => {
      log.push(`${name}:start`); await tick(); log.push(`${name}:end`); return name;
    });
    assert.deepEqual(await Promise.all([call("a"), call("b")]), ["a", "b"]);
    assert.deepEqual(log, ["a:start", "a:end", "b:start", "b:end"]);
  });

  it("keeps the queue moving after a failed call", async () => {
    const ctx = fakeCtx();
    await assert.rejects(withProjectLock(ctx, async () => { throw new Error("boom"); }), /boom/);
    assert.equal(await withProjectLock(ctx, async () => "next"), "next");
  });

  it("separate sessions do not block each other", async () => {
    const a = fakeCtx();
    const b = fakeCtx();
    const log: string[] = [];
    await Promise.all([
      withProjectLock(a, async () => { log.push("a:start"); await tick(); log.push("a:end"); }),
      withProjectLock(b, async () => { log.push("b:start"); await tick(); log.push("b:end"); }),
    ]);
    assert.deepEqual(log.slice(0, 2), ["a:start", "b:start"]);
  });
});
