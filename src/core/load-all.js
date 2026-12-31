// Read EVERY matching row, however many there are. The database service returns at most 1,000 rows
// per request and says nothing when it leaves some out, whatever .limit() asks for, so a big
// program's totals, reports and labels silently came up short.
//
//   const { data, error } = await loadAll(() => SB.from("items").select("*").eq("org_id", id).order("added", { ascending:false }));
//
// makeQuery must build a fresh query each time. `key` is a unique column in the select: it settles
// ties in the caller's sort (a CSV import gives many items the same time), so pages never overlap.
// If a page fails twice, returns the rows read so far WITH the error (data is null if there are none)
// and <ItemsShortNotice/> tells the user, whichever screen asked.
export const ROWS_PER_REQUEST = 1000; // must not be above the project's "Max rows" setting in Supabase

let short = false;
const listeners = new Set();
export const someRowsMissing = {
  get: () => short,
  subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
};

export async function loadAll(makeQuery, key = "id") {
  const rows = [], seen = new Set();
  for (let from = 0; ; from += ROWS_PER_REQUEST) {
    const page = () => makeQuery().order(key).range(from, from + ROWS_PER_REQUEST - 1);
    let { data, error } = await page();
    if (error) ({ data, error } = await page());
    if (error) { console.error("Couldn't load every row:", error.message || error); short = true; listeners.forEach((fn) => fn()); return { data: rows.length ? rows : null, error }; }
    // An item added while we read pushes the last row of one page onto the next; keep it once.
    for (const r of data || []) if (!seen.has(r[key])) { seen.add(r[key]); rows.push(r); }
    if (!data || data.length < ROWS_PER_REQUEST) return { data: rows, error: null };
  }
}
