// The sign-in must outlive an iPhone emptying the site's storage while the page is open, and must
// never outlive a real sign-out. Runs the website's copy and the phone app's copy (app.html).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { makeSessionStore as webStore } from "./session-store.js";

const cut = (file) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), "utf8").split("// BEGIN_SESSION_STORE\n")[1].split("// END_SESSION_STORE")[0];
const phoneBlock = cut("../public/app.html");
const phoneStore = new Function(phoneBlock + "\nreturn makeSessionStore;")();
const disk = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const KEY = "sb-test-auth-token";

it("the phone app's copy is the same as the website's", () => expect(phoneBlock).toBe(cut("./session-store.js")));

describe.each([["website", webStore], ["phone app", phoneStore]])("%s", (_, makeStore) => {
  it("keeps the sign-in when the browser empties everything", () => {
    const d = disk(), s = makeStore(() => d);
    s.setItem(KEY, "token"); d.m.clear();
    expect(s.getItem(KEY)).toBe("token");
    expect(s.getItem(KEY)).toBe("token"); // and keeps keeping it
    expect(d.m.size).toBe(0);             // without writing it back
  });
  it("covers a sign-in saved before this change", () => {
    const d = disk(); d.setItem(KEY, "old");
    const s = makeStore(() => d);
    expect(s.getItem(KEY)).toBe("old"); d.m.clear();
    expect(s.getItem(KEY)).toBe("old");
  });
  it("signing out here ends it, emptied or not", () => {
    for (const emptied of [false, true]) {
      const d = disk(), s = makeStore(() => d);
      s.setItem(KEY, "token"); if (emptied) d.m.clear();
      s.removeItem(KEY);
      expect(s.getItem(KEY)).toBe(null);
    }
  });
  it("a sign-out on another page ends it, and it stays ended", () => {
    const d = disk(), s = makeStore(() => d);
    s.setItem(KEY, "token"); d.removeItem(KEY);
    expect(s.getItem(KEY)).toBe(null); d.m.clear();
    expect(s.getItem(KEY)).toBe(null);
  });
  it("told of a sign-out in another tab after the storage was emptied", () => {
    const d = disk(), s = makeStore(() => d);
    s.setItem(KEY, "token"); d.m.clear(); s.forget();
    expect(s.getItem(KEY)).toBe(null);
  });
  it("a renewal after the storage was emptied stays in memory, so a new tab is signed out", () => {
    const d = disk(), s = makeStore(() => d);
    s.setItem(KEY, "a"); d.m.clear(); s.setItem(KEY, "renewed");
    expect(s.getItem(KEY)).toBe("renewed");
    expect(d.m.size).toBe(0);
    expect(makeStore(() => d).getItem(KEY)).toBe(null);
  });
  it("a sign-out in another tab ends it even if the storage was emptied and the message was missed", () => {
    const d = disk(), here = makeStore(() => d), other = makeStore(() => d);
    here.setItem(KEY, "token"); expect(other.getItem(KEY)).toBe("token");
    d.m.clear(); other.removeItem(KEY);
    expect(here.getItem(KEY)).toBe(null);
  });
  it("signing in again after signing out on an emptied page is saved as usual", () => {
    const d = disk(), s = makeStore(() => d);
    s.setItem(KEY, "a"); d.m.clear(); s.removeItem(KEY); s.setItem(KEY, "b");
    expect(d.getItem(KEY)).toBe("b");
  });
  it("a newer sign-in from another tab wins", () => {
    const d = disk(), s = makeStore(() => d);
    s.setItem(KEY, "a"); d.setItem(KEY, "b");
    expect(s.getItem(KEY)).toBe("b");
  });
  it("works when storage is full or blocked", () => {
    const d = disk(); d.setItem(KEY, "old"); d.setItem = () => { throw new Error("QuotaExceeded"); };
    const full = makeStore(() => d); full.setItem(KEY, "new");
    expect(full.getItem(KEY)).toBe("new");
    const none = makeStore(() => { throw new Error("SecurityError"); });
    expect(none.getItem(KEY)).toBe(null); none.setItem(KEY, "x"); expect(none.getItem(KEY)).toBe("x");
    none.removeItem(KEY); expect(none.getItem(KEY)).toBe(null);
  });
  it("real Supabase client: a photo sent after the storage is emptied is still signed in", async () => {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"), exp = Math.floor(Date.now() / 1000) + 3600;
    const token = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: "u", role: "authenticated", exp }) + ".c2ln";
    const d = disk(), sent = [];
    d.setItem(KEY, JSON.stringify({ access_token: token, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: exp, user: { id: "u" } }));
    const sb = createClient("https://test.supabase.co", "anon-key", { auth: { storage: makeStore(() => d), storageKey: KEY, autoRefreshToken: false }, realtime: { transport: class {} }, // unused here; Node 20 has no WebSocket of its own
      global: { fetch: async (u, o) => { sent.push(new Headers(o.headers).get("authorization")); return new Response("{}", { status: 200 }); } } });
    expect((await sb.auth.getSession()).data.session.user.id).toBe("u");
    d.m.clear();
    await sb.storage.from("item-photos").upload("u/1.jpg", new Blob(["x"]));
    expect(sent).toEqual(["Bearer " + token]);
  });
});
