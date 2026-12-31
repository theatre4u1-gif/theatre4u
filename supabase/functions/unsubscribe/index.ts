// Public unsubscribe endpoint for marketing emails (CAN-SPAM).
// GET  /unsubscribe?t=<token>            -> opt the org out, then to a confirmation page
// GET  /unsubscribe?t=<token>&action=resubscribe -> opt back in
// POST /unsubscribe?t=<token>            -> one-click (List-Unsubscribe-Post), returns 200
// No auth required (deploy with verify_jwt=false); the random per-org token is the credential.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// Supabase shows a function's page as raw code, so people are sent to a page on the brand's website. That page must be
// live first (check its title says "... emails"), since a missing page shows the home page.
const PAGE = SUPABASE_URL.includes("//mdwuholylehviwezmadf.")
  ? "https://bintrove.com/bintrove-email.html"
  : "https://www.theatre4u.org/theatre4u-email.html";
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

// Some mail gateways / link rewriters deliver the unsubscribe link with the token
// base64 encoded and truncated (observed in the wild: ".../unsubscribe/YzdjZDY4Nz",
// which is base64 of the first characters of a real token). A silently failed
// unsubscribe is a CAN-SPAM problem, so recover the token where we safely can.
const TOKEN_PREFIX = /^[0-9a-fA-F]{4,}(-[0-9a-fA-F]*)*$/;
const MIN_PREFIX = 7;

function decodeMangled(seg: string): string {
  try {
    const b64 = seg.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const out = atob(padded);
    return /^[\x20-\x7e]*$/.test(out) ? out : "";
  } catch {
    return "";
  }
}

// Resolve a partial token to exactly one org. Ambiguous or too-short prefixes are refused.
async function resolvePrefix(prefix: string): Promise<string | null> {
  if (prefix.replace(/-/g, "").length < MIN_PREFIX) return null;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/orgs?select=unsubscribe_token`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  });
  if (!r.ok) return null;
  const rows = await r.json().catch(() => []);
  if (!Array.isArray(rows)) return null;
  const hits = rows
    .map((o: { unsubscribe_token?: string }) => o?.unsubscribe_token ?? "")
    .filter((t: string) => t && t.toLowerCase().startsWith(prefix.toLowerCase()));
  return hits.length === 1 ? hits[0] : null;
}

async function setOptOut(token: string, value: boolean): Promise<boolean> {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/orgs?unsubscribe_token=eq.${token}`, {
    method: "PATCH",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify({ email_opt_out: value }),
  });
  if (!r.ok) return false;
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) && rows.length > 0;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  // Token can arrive as a path segment (/unsubscribe/<token> or /unsubscribe/<token>/resubscribe)
  // or as a ?t= query. Path form is more robust for email links (query params can be dropped).
  const parts = url.pathname.split("/").filter(Boolean);
  let token = (url.searchParams.get("t") || url.searchParams.get("token") || "").trim();
  let action = (url.searchParams.get("action") || "").trim();
  let rawSeg = "";
  if (parts.length) {
    const last = parts[parts.length - 1];
    if (last === "resubscribe") {
      action = "resubscribe";
      if (parts.length >= 2) {
        const prev = parts[parts.length - 2];
        if (UUID.test(prev)) token = prev; else rawSeg = prev;
      }
    } else if (!UUID.test(token) && UUID.test(last)) {
      token = last;
    } else if (!UUID.test(token) && last !== "unsubscribe") {
      rawSeg = last;
    }
  }

  // Recovery path: the segment was not a clean UUID. Log it (so mangling patterns are
  // visible in the function logs) and try to decode / prefix-match it to one org.
  if (!UUID.test(token) && rawSeg) {
    console.log(`unsubscribe: non-UUID token segment received: ${rawSeg}`);
    const decoded = decodeMangled(rawSeg);
    if (UUID.test(decoded)) {
      token = decoded;
    } else {
      const candidate = decoded && TOKEN_PREFIX.test(decoded) ? decoded : (TOKEN_PREFIX.test(rawSeg) ? rawSeg : "");
      if (candidate) {
        const full = await resolvePrefix(candidate).catch(() => null);
        if (full) {
          console.log(`unsubscribe: recovered token from partial "${rawSeg}"`);
          token = full;
        }
      }
    }
  }

  // One-click unsubscribe (email clients POST to the List-Unsubscribe URL)
  if (req.method === "POST") {
    if (UUID.test(token)) await setOptOut(token, true);
    return new Response("ok", { status: 200 });
  }

  // After the # so the website never receives it.
  const goTo = (say: string) => new Response(null, { status: 303, headers: { Location: `${PAGE}#${say}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  if (!UUID.test(token)) return goTo("problem");
  const on = action === "resubscribe";
  if (!(await setOptOut(token, !on).catch(() => false))) return goTo("problem");
  return goTo(on ? "on" : `off.${token}`);
});
