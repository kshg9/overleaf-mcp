import { describe, it, expect } from "vitest";
import { mergeSetCookies, updateCookieJar } from "../src/util/cookies.js";

describe("mergeSetCookies (WS upgrade)", () => {
  it("adds new cookies such as GCLB and keeps existing names untouched", () => {
    const headers = new Headers();
    headers.append("set-cookie", "GCLB=pin123; path=/; HttpOnly");
    headers.append("set-cookie", "overleaf.sid=other; path=/");
    expect(mergeSetCookies("overleaf.sid=abc; something=1", headers)).toBe(
      "overleaf.sid=abc; something=1; GCLB=pin123",
    );
  });

  it("returns the header unchanged when there are no new cookies", () => {
    const headers = new Headers({ "set-cookie": "overleaf.sid=abc; path=/" });
    expect(mergeSetCookies("overleaf.sid=abc", headers)).toBe("overleaf.sid=abc");
  });

  it("overwrites stale transient load-balancer cookies such as GCLB", () => {
    const headers = new Headers();
    headers.append("set-cookie", "GCLB=fresh456; path=/; HttpOnly");
    headers.append("set-cookie", "overleaf.sid=ignored; path=/");
    expect(mergeSetCookies("overleaf.sid=abc; GCLB=stale123", headers)).toBe(
      "overleaf.sid=abc; GCLB=fresh456",
    );
  });
});

describe("updateCookieJar (persisted session cookies)", () => {
  it("rotates tracked cookies and ignores transient load balancer cookies", () => {
    const headers = new Headers();
    headers.append("set-cookie", "overleaf.sid=new; path=/; HttpOnly; Secure");
    headers.append("set-cookie", "GCLB=pin; path=/");
    expect(updateCookieJar("overleaf.sid=old; other=1", headers)).toBe("overleaf.sid=new; other=1");
  });

  it("supports adding Overleaf-prefixed cookies and deleting expired ones", () => {
    const add = new Headers({ "set-cookie": "overleaf_session2=xyz; path=/" });
    expect(updateCookieJar("overleaf.sid=old", add)).toBe("overleaf.sid=old; overleaf_session2=xyz");
    const del = new Headers({ "set-cookie": "overleaf.sid=; Max-Age=0; path=/" });
    expect(updateCookieJar("overleaf.sid=old; other=1", del)).toBe("other=1");
  });

  it("never adds arbitrary third-party cookies and returns null when unchanged", () => {
    const headers = new Headers({ "set-cookie": "analytics=1; path=/" });
    expect(updateCookieJar("overleaf.sid=old", headers)).toBeNull();
    const same = new Headers({ "set-cookie": "overleaf.sid=old; path=/" });
    expect(updateCookieJar("overleaf.sid=old", same)).toBeNull();
    expect(updateCookieJar("overleaf.sid=old", new Headers())).toBeNull();
  });
});
