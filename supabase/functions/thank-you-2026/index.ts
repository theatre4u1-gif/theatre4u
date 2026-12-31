// thank-you-2026: Bob's year-end thank-you to Theatre4u members. Sends once per address, on one evening only.
// POST {"step":"photo"} puts the photo in the public community-photos bucket. {"step":"count"} counts the
// members and sends nothing. {"step":"send"} sends. No key is needed (verify_jwt=false): sending works only between
// OPENS and CLOSES, never twice to anyone (email_sequence, email_num 98), and answers hold counts, never addresses.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const OPENS = Date.parse("2027-01-01T01:59:00Z"); // 6 PM Pacific, December 31
const CLOSES = Date.parse("2027-01-01T05:00:00Z"); // 9 PM Pacific
const EMAIL_NUM = 98; // the follow-up scheduler only sends 0-6
const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SCHOOLS = SB_URL.includes("//ldmmphwivnnboyhlxipl.");
const PHOTO_PATH = "community/theatre4u-booth-2026.jpg";
const PHOTO = `${SB_URL}/storage/v1/object/public/community-photos/${PHOTO_PATH}`;
const sb = createClient(SB_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

type Org = Record<string, unknown> & { id: string };
type Person = { org: string; email: string; hi: string; unsub: string };

const clean = (v: unknown) => String(v ?? "").trim().toLowerCase();
const domainOf = (v: unknown) => clean(v).split("@").pop() || "";
// Same rule as isStudentAccount in send-sequence-email: students don't get mail meant for program owners.
const STUDENT_DOMAIN = /^g\.coppellisd\.com$|^(.+\.)?(students?|stu)\..+\..+$/;
const STAFF_DOMAINS = ["hbuhsd.edu", "coppellisd.com"];
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// "Hi Dana," only when the first word is plainly a name; otherwise "Hi,".
export function greeting(name: unknown): string {
  const first = String(name ?? "").trim().split(/\s+/)[0] || "";
  if (!/^\p{L}[\p{L}'’-]+$/u.test(first) || /^(mr|mrs|ms|miss|mx|dr|prof|the|theatre|theater|drama|artstracker|hott)$/i.test(first)) return "Hi,";
  const plain = first === first.toLowerCase() || (first.length > 2 && first === first.toUpperCase());
  return `Hi ${plain ? first[0].toUpperCase() + first.slice(1).toLowerCase() : first},`;
}

// Same list Bob approved: Theatre4u members, one email per address.
export function pick(orgs: Org[], done: Set<string>): Person[] {
  const optedOut = new Set(orgs.filter((o) => o.email_opt_out).map((o) => clean(o.email)));
  const had = new Set(orgs.filter((o) => done.has(o.id)).map((o) => clean(o.email)));
  const people = new Map<string, Person>();
  for (const o of orgs) {
    const email = clean(o.email);
    if (o.is_internal || o.deleted_at || ["closed", "deleted"].includes(String(o.account_status))) continue;
    if (o.kind === "home" || o.org_type === "home" || (o.vertical || "theatre") !== "theatre") continue;
    if (clean(o.signup_domain).includes("artstracker") || !o.unsubscribe_token) continue;
    if (!/^[^@\s,;<>"]+@[^@\s,;<>"]+\.[a-z]{2,}$/.test(email) || /\.orh$/.test(email)) continue;
    if (/hbuhsd\.edu$|@g\.coppellisd\.com$|theatre4u1|^rzickjr|@theatre4u\.or|@artstracker\.or/.test(email)) continue;
    if (o.student || STUDENT_DOMAIN.test(domainOf(email))) continue;
    if (optedOut.has(email) || had.has(email)) continue;
    const seen = people.get(email);
    if (seen && (seen.hi !== "Hi," || greeting(o.director_name) === "Hi,")) continue;
    people.set(email, { org: o.id, email, hi: greeting(o.director_name), unsub: `${SB_URL}/functions/v1/unsubscribe/${o.unsubscribe_token}` });
  }
  return [...people.values()];
}

const WORDS = [
  "Thank you for being part of Theatre4u in 2026.",
  "I built Theatre4u to solve challenges I faced in my years in theatre and theatre education. Now it is growing into a community, and that is because of you.",
  "Just look at what you have done so far together. More than 150 programs have signed up, and you have added more than 6,700 costumes, props, set pieces and more, most of it in just the last few months.",
  "When we share what we have, we all benefit. If you know another program that would like to join us, please invite them. Every program is welcome.",
  "Thank you all for everything you do for your community, students, casts, and crews. Happy New Year.",
];
const CAPTION = "My wife and me at our conference booth this year";
const ADDRESS = "Artstracker LLC, 10441 Stanford Ave., #1155, Garden Grove, CA 92842";
const WHY = "You are receiving this because you signed up for Theatre4u.";

export function message(p: Person) {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f5f0e8;font-family:Arial,Helvetica,sans-serif;color:#281b22">
<div style="max-width:560px;margin:0 auto;background:#ffffff">
<div style="background:#4C1035;padding:18px 28px;font-family:Georgia,serif;font-size:21px;font-weight:700;color:#ffffff">Theatre4u</div>
<div style="padding:26px 28px 10px;font-size:16px;line-height:1.65">
<p style="margin:0 0 16px">${esc(p.hi)}</p>
${WORDS.map((w) => `<p style="margin:0 0 16px">${esc(w)}</p>`).join("\n")}
<p style="margin:0 0 20px">Bob Zick<br>Theatre4u<br><a href="https://theatre4u.org" style="color:#841C56">https://theatre4u.org</a></p>
<img src="${PHOTO}" width="504" alt="Bob Zick and his wife at the Theatre4u booth" style="display:block;width:100%;max-width:504px;height:auto;border-radius:10px">
<p style="margin:8px 0 18px;font-size:13px;color:#6b5b52">${CAPTION}</p>
</div>
<div style="padding:16px 28px;border-top:1px solid #e8e0d0;font-size:12px;line-height:1.7;color:#6b5b52;text-align:center">${ADDRESS}<br>${WHY}<br><a href="${p.unsub}" style="color:#6b5b52">Unsubscribe</a></div>
</div></body></html>`;
  const text = [p.hi, ...WORDS, "Bob Zick\nTheatre4u\nhttps://theatre4u.org", `--\n${ADDRESS}\n${WHY}\nUnsubscribe: ${p.unsub}`].join("\n\n");
  return {
    from: "Bob Zick at Theatre4u <hello@theatre4u.org>",
    reply_to: "hello@theatre4u.org",
    to: [p.email],
    subject: "Thank you for 2026",
    html,
    text,
    headers: {
      "List-Unsubscribe": `<${p.unsub}>, <mailto:hello@theatre4u.org?subject=unsubscribe>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}

// Marks the accounts whose only roles are crew or house in someone else's program, with an empty free program of their own.
async function markStudents(orgs: Org[]) {
  const roles = new Map<string, { org_id: string; role: string }[]>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("org_members").select("org_id,user_id,role").order("org_id").order("user_id").range(from, from + 999);
    if (error) throw new Error("org_members: " + error.message);
    for (const m of data) roles.set(m.user_id, [...(roles.get(m.user_id) ?? []), m]);
    if (data.length < 1000) break;
  }
  for (const o of orgs) {
    if (STAFF_DOMAINS.includes(domainOf(o.email)) || (o.plan || "free") !== "free") continue;
    const theirs = (roles.get(String(o.owner_id || o.id)) ?? []).filter((m) => m.org_id !== o.id);
    if (!theirs.length || !theirs.every((m) => ["crew", "house"].includes(m.role))) continue;
    const { count, error } = await sb.from("items").select("id", { count: "exact", head: true }).eq("org_id", o.id);
    if (error) throw new Error("items: " + error.message);
    o.student = !count;
  }
}

async function everyone(): Promise<Person[]> {
  const orgs: Org[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("orgs")
      .select("id,email,director_name,vertical,signup_domain,unsubscribe_token,email_opt_out,account_status,deleted_at,kind,org_type,is_internal,owner_id,plan")
      .order("created_at").order("id").range(from, from + 999);
    if (error) throw new Error("orgs: " + error.message);
    orgs.push(...(data as Org[]));
    if (data.length < 1000) break;
  }
  await markStudents(orgs);
  const { data: sent, error } = await sb.from("email_sequence").select("org_id").eq("email_num", EMAIL_NUM).limit(1000);
  if (error) throw new Error("email_sequence: " + error.message);
  return pick(orgs, new Set(sent.map((s) => s.org_id as string)));
}

async function send(people: Person[]) {
  let sent = 0, failed = 0;
  for (let i = 0; i < people.length; i += 50) {
    // Claim first: a second run at the same time gets no rows back for these people, so nobody is emailed twice.
    const { data: mine, error } = await sb.from("email_sequence")
      .upsert(people.slice(i, i + 50).map((p) => ({ org_id: p.org, email_num: EMAIL_NUM, status: "sending" })), { onConflict: "org_id,email_num", ignoreDuplicates: true })
      .select("org_id");
    if (error) throw new Error("claim: " + error.message);
    const ids = new Set(mine.map((m) => m.org_id));
    const group = people.slice(i, i + 50).filter((p) => ids.has(p.org));
    if (!group.length) continue;
    const res = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`,
        "Content-Type": "application/json",
        "x-batch-validation": "permissive", // one bad address must not stop the other 49
        "Idempotency-Key": `thank-you-2026-${group[0].org}`,
      },
      body: JSON.stringify(group.map(message)),
    }).catch(() => null);
    const body = res?.ok ? await res.json().catch(() => null) : null;
    if (!body) console.error("thank-you-2026: batch refused", res?.status);
    const bad = new Set((body?.errors ?? []).map((e: { index: number }) => e.index));
    const good = body ? group.filter((_, n) => !bad.has(n)) : [];
    const lost = group.filter((p) => !good.includes(p));
    if (good.length) {
      await sb.from("email_sequence").upsert(
        good.map((p, n) => ({ org_id: p.org, email_num: EMAIL_NUM, status: "sent", resend_id: body.data?.[n]?.id ?? null })),
        { onConflict: "org_id,email_num" },
      );
    }
    if (lost.length) await sb.from("email_sequence").update({ status: "error" }).eq("email_num", EMAIL_NUM).in("org_id", lost.map((p) => p.org));
    sent += good.length;
    failed += lost.length;
    await new Promise((r) => setTimeout(r, 700)); // Resend allows a few requests a second
  }
  return { sent, failed };
}

const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (!SCHOOLS || req.method !== "POST") return say(405, { error: "not here" });
  const { step } = await req.json().catch(() => ({}));
  try {
    if (step === "photo") {
      const file = await fetch(new URL("./booth.jpg", import.meta.url));
      if (!file.ok) throw new Error("photo " + file.status);
      const { error } = await sb.storage.from("community-photos").upload(PHOTO_PATH, await file.arrayBuffer(), { contentType: "image/jpeg", upsert: false });
      return say(200, { photo: PHOTO, note: error ? error.message : "uploaded" });
    }
    if (step === "count") {
      const people = await everyone();
      return say(200, { ready: people.length, byName: people.filter((p) => p.hi !== "Hi,").length });
    }
    if (step === "send") {
      if (Date.now() < OPENS || Date.now() > CLOSES) return say(403, { error: "outside the sending window" });
      if (!(await fetch(PHOTO, { method: "HEAD" })).ok) throw new Error("photo missing");
      return say(200, await send(await everyone()));
    }
    return say(400, { error: "unknown step" });
  } catch (e) {
    console.error("thank-you-2026:", String(e));
    return say(500, { error: "failed" });
  }
});
