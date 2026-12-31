// A stand-in for the database service: sorts, applies the range, and never returns more than
// 1,000 rows, without saying so. Runs against the website's loadAll and the phone app's own copy.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadAll as website } from "./load-all.js";

const html = readFileSync(fileURLToPath(new URL("../public/app.html", import.meta.url)), "utf8");
const phone = new Function(html.split("// BEGIN_LOAD_ALL")[1].split("// END_LOAD_ALL")[0] + "\nreturn loadAll;")();

const CAP = 1000;
function service(rows, { failOn = () => false, afterPage = () => {} } = {}) {
  const calls = [];
  const from = () => {
    const sorts = []; let a = 0, b = Infinity;
    const q = {
      order: (col, o = {}) => { sorts.push([col, o.ascending === false ? -1 : 1]); return q; },
      range: (x, y) => { a = x; b = y; return q; },
      limit: (n) => { b = n - 1; return q; },
      then: (ok) => {
        calls.push([a, b]);
        if (failOn(calls.length, a)) return ok({ data: null, error: { message: "timeout" } });
        // Ties come back in no particular order, as in Postgres.
        const data = rows.map((r) => [Math.random(), r]).sort((x, y) => {
          for (const [c, d] of sorts) if (x[1][c] !== y[1][c]) return x[1][c] < y[1][c] ? -d : d;
          return x[0] - y[0];
        }).map((x) => x[1]).slice(a, Math.min(b + 1, a + CAP));
        afterPage(rows, calls.length);
        return ok({ data, error: null });
      },
    };
    return q;
  };
  return { from, calls };
}
// Same `added` for every 400 rows, like a CSV import.
const make = (n) => Array.from({ length: n }, (_, i) => ({ id: "i" + String(i).padStart(5, "0"), added: 5000 - Math.floor(i / 400) }));
const newest = (s) => () => s.from().order("added", { ascending: false });

describe.each([["website", website], ["phone app", phone]])("loadAll (%s)", (_, loadAll) => {
  it("the old way really does lose items", async () => {
    const { data } = await service(make(1935)).from().order("added", { ascending: false }).limit(2000);
    expect(data.length).toBe(1000);
  });
  it.each([0, 1, 999, 1000, 1001, 1935, 2000, 10250])("returns all %i items once each, newest first", async (n) => {
    const rows = make(n), s = service(rows);
    const { data, error } = await loadAll(newest(s));
    expect(error).toBe(null);
    expect(data).toEqual(rows);
    expect(s.calls.length).toBe(Math.floor(n / 1000) + 1);
  });
  it("keeps an item once when another is added while reading", async () => {
    const s = service(make(1500), { afterPage: (rows, call) => { if (call === 1) rows.unshift({ id: "new", added: 9999 }); } });
    const { data } = await loadAll(newest(s));
    expect(new Set(data.map((r) => r.id)).size).toBe(data.length);
    expect(data.length).toBe(1500);
  });
  it("tries a failed page again", async () => {
    const { data, error } = await loadAll(newest(service(make(1500), { failOn: (call) => call === 2 })));
    expect(error).toBe(null);
    expect(data.length).toBe(1500);
  });
  it("says so when a page keeps failing, and keeps what it read", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const part = await loadAll(newest(service(make(1500), { failOn: (_, from) => from === 1000 })));
    expect(part.data.length).toBe(1000);
    expect(part.error).toBeTruthy();
    const none = await loadAll(newest(service(make(5), { failOn: () => true })));
    expect(none).toMatchObject({ data: null, error: { message: "timeout" } });
    quiet.mockRestore();
  });
  it("can page a table whose unique column isn't id", async () => {
    const rows = make(1200).map((r) => ({ code: r.id }));
    const { data } = await loadAll(() => service(rows).from(), "code");
    expect(data.length).toBe(1200);
  });
});
