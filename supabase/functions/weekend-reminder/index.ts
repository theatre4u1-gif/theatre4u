// weekend-reminder — BinTrove "Remind me this weekend". BinTrove project only.
//
// Sends one email to each home that tapped the button and whose day has come (table weekend_reminders).
// Never to anyone who unsubscribed or closed their account. One per home, ever.
// Called by the weekend job with x-internal-secret. Body {"dry_run":true} only counts.
//
// Deploy: BinTrove runs a one-line import of this file pinned to a commit, verify_jwt false.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_KEY   = Deno.env.get("RESEND_API_KEY") ?? "";
const CRON_SECRET  = Deno.env.get("INTERNAL_CRON_SECRET") ?? "";
const IS_BINTROVE_PROJECT = SUPABASE_URL.includes("mdwuholylehviwezmadf");

const FROM = "Bob Zick at BinTrove <hello@bintrove.com>";
const REPLY = "hello@bintrove.com";
const LINK = "https://bintrove.com/?photo=1";
const ADDRESS = "BinTrove — Artstracker LLC · 10441 Stanford Ave., #1155, Garden Grove, CA 92842";
const SUBJECT = "Your reminder: one bin, one photo";
const MAX_TRIES = 3, MAX_PER_RUN = 50, STUCK_MS = 15 * 60000;
const MAX_LATE_DAYS = 8; // later than this, a "this weekend" reminder makes no sense

const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "Content-Type": "application/json" } });

function sameSecret(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const daysLate = (day: string, sendOn: string) => Math.round((Date.parse(day) - Date.parse(sendOn)) / 86400000);

function letter(unsubscribe: string): { html: string; text: string } {
  const p = (t: string) => `<p style="font-size:16px;line-height:1.6;color:#163230;margin:0 0 16px">${t}</p>`;
  const html = `<!doctype html><html><body style="margin:0;background:#F3F7F6;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<div style="max-width:520px;margin:0 auto;padding:24px 16px">
<div style="background:#ffffff;border-radius:14px;padding:28px 24px">
<img src="https://bintrove.com/logo-mark-bintrove.png" alt="BinTrove" width="44" height="44" style="display:block;margin:0 0 18px">
${p("You asked us to remind you this weekend, so here it is.")}
${p("Pick one bin. Open it, and take one photo of what's inside. BinTrove lists the things it sees, you check the list and name the bin, and that bin is done.")}
<a href="${LINK}" style="display:block;background:#0F6E6B;color:#ffffff;text-decoration:none;text-align:center;font-size:18px;font-weight:700;border-radius:12px;padding:16px;margin:0 0 18px">Take a photo of one bin</a>
${p("This is the only reminder we'll send. If something got in the way last time, just reply and tell me. I read every one.")}
${p("Warmly,<br>Bob")}
</div>
<p style="font-size:12px;line-height:1.6;color:#5d706d;text-align:center;margin:18px 0 0">${ADDRESS}<br><a href="${unsubscribe}" style="color:#5d706d">Unsubscribe</a></p>
</div></body></html>`;
  const text = `You asked us to remind you this weekend, so here it is.

Pick one bin. Open it, and take one photo of what's inside. BinTrove lists the things it sees, you check the list and name the bin, and that bin is done.

Take a photo of one bin: ${LINK}

This is the only reminder we'll send. If something got in the way last time, just reply and tell me. I read every one.

Warmly,
Bob

${ADDRESS}
Unsubscribe: ${unsubscribe}`;
  return { html, text };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!IS_BINTROVE_PROJECT) return json({ error: "wrong_project" }, 400);
  if (CRON_SECRET.length < 20 || !sameSecret(req.headers.get("x-internal-secret") ?? "", CRON_SECRET)) return json({ error: "unauthorized" }, 401);
  const body = await req.json().catch(() => ({}));
  const sb = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const day = today(), out = { due: 0, sent: 0, failed: 0, skipped: 0, expired: 0 };

  const { data: rows, error } = await sb.from("weekend_reminders").select("org_id,send_on,status,attempts,claimed_at")
    .in("status", ["waiting", "failed", "claimed"]).lte("send_on", day).lt("attempts", MAX_TRIES).order("send_on").limit(MAX_PER_RUN);
  if (error) return json({ error: "db" }, 500);
  // "claimed" and never finished means a run stopped halfway. Resend gets the same key, so it can't go out twice.
  const due = (rows ?? []).filter((r: any) => r.status !== "claimed" || !r.claimed_at || Date.now() - Date.parse(r.claimed_at) > STUCK_MS);
  out.due = due.length;
  if (body?.dry_run) return json({ dry_run: true, ...out });
  if (!RESEND_KEY) return json({ error: "email_not_set_up" }, 500);

  for (const r of due) {
    const note = (patch: Record<string, unknown>) => sb.from("weekend_reminders").update(patch).eq("org_id", r.org_id).eq("status", "claimed");
    const { data: mine } = await sb.from("weekend_reminders").update({ status: "claimed", claimed_at: new Date().toISOString(), attempts: r.attempts + 1 })
      .eq("org_id", r.org_id).eq("status", r.status).eq("attempts", r.attempts).select("org_id");
    if (!mine?.length) continue; // another run has it
    if (daysLate(day, r.send_on) > MAX_LATE_DAYS) { await note({ status: "expired" }); out.expired++; continue; }

    // Read again right before sending: they may have unsubscribed since they tapped.
    const { data: org, error: orgErr } = await sb.from("orgs").select("id,kind,email,email_opt_out,account_status,deleted_at,unsubscribe_token").eq("id", r.org_id).maybeSingle();
    if (orgErr) { await note({ status: "failed", last_error: "home_not_read" }); out.failed++; continue; }
    if (!org || org.kind !== "home" || org.email_opt_out || org.deleted_at || (org.account_status && org.account_status !== "active") || !String(org.email ?? "").trim() || !org.unsubscribe_token) {
      await note({ status: "skipped" }); out.skipped++; continue;
    }
    const unsubscribe = `${SUPABASE_URL}/functions/v1/unsubscribe/${org.unsubscribe_token}`;
    let id: string | null = null, why = "";
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + RESEND_KEY, "Content-Type": "application/json", "Idempotency-Key": "weekend-reminder-" + r.org_id },
        body: JSON.stringify({ from: FROM, to: [org.email], reply_to: REPLY, subject: SUBJECT, ...letter(unsubscribe),
          headers: { "List-Unsubscribe": `<${unsubscribe}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) id = d.id ?? ""; else why = "resend_" + res.status;
    } catch { why = "resend_no_answer"; }
    if (id === null) { await note({ status: "failed", last_error: why }); out.failed++; continue; }

    const at = new Date().toISOString();
    await note({ status: "sent", sent_at: at, resend_id: id, last_error: null }); out.sent++;
    // Number 0 makes the follow-up scheduler wait its usual two days after this email.
    const { error: seqErr } = await sb.from("email_sequence").upsert({ org_id: r.org_id, email_num: 0, status: "sent", attempts: 1, resend_id: id, sent_at: at }, { onConflict: "org_id,email_num" });
    if (seqErr) console.error("weekend-reminder: sent, but the follow-ups weren't told to wait");
    await new Promise((ok) => setTimeout(ok, 550)); // Resend allows two a second
  }
  return json(out);
});
