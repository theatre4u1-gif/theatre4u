// lend-to-program — owner-initiated loan between two Theatre4u programs.
// The lender picks another program and lends an item to it directly (no request/approval
// from the borrower). One loan, two mirrored rows sharing a loan_group_id:
//   • lender:  direction 'out'  (written with the caller's token, so RLS proves ownership)
//   • borrower: direction 'in'  (written by service role as a trusted mirror)
// Both rows appear on each side's "Borrowed & Lent" tab under normal RLS.
// Actions: create | return | reopen | delete. return/reopen/delete sync BOTH rows.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: CORS });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const auth = req.headers.get("Authorization") || "";
    if (!auth) return json({ ok: false, error: "unauthorized" }, 401);

    const userClient = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: auth } } });
    const svc = createClient(SUPABASE_URL, SERVICE);

    const body = await req.json().catch(() => ({}));
    const action = body.action || "create";

    // Program picker search — service role (avoids cross-org RLS on orgs). Caller must be a real user.
    if (action === "search_programs") {
      const { data: u } = await userClient.auth.getUser();
      if (!u?.user) return json({ ok: false, error: "unauthorized" }, 401);
      const q = String(body.q || "").trim();
      const exclude = String(body.exclude_org_id || "");
      let query = svc.from("orgs").select("id,name,location").order("name").limit(40);
      if (q) query = query.ilike("name", `%${q}%`);
      const { data } = await query;
      const list = (data || []).filter((o: { id: string }) => o.id !== exclude).slice(0, 20);
      return json({ ok: true, programs: list });
    }

    if (action === "create") {
      const { lender_org_id, borrower_org_id, item_name, item_ref, quantity, date_out, due_date, notes } = body;
      if (!lender_org_id || !borrower_org_id || !item_name) return json({ ok: false, error: "missing_fields" }, 400);
      if (lender_org_id === borrower_org_id) return json({ ok: false, error: "same_org" }, 400);

      const { data: orgs } = await svc.from("orgs").select("id,name,email").in("id", [lender_org_id, borrower_org_id]);
      const lender = (orgs || []).find((o: { id: string }) => o.id === lender_org_id);
      const borrower = (orgs || []).find((o: { id: string }) => o.id === borrower_org_id);
      if (!lender || !borrower) return json({ ok: false, error: "org_not_found" }, 404);

      const gid = crypto.randomUUID();
      const qty = parseInt(String(quantity), 10) || 1;
      const common = {
        item_name: String(item_name).trim(),
        item_ref: item_ref || null,
        quantity: qty,
        date_out: date_out || new Date().toISOString().slice(0, 10),
        due_date: due_date || null,
        notes: notes ? String(notes).trim() : null,
        returned: false,
        loan_group_id: gid,
      };

      // Lender 'out' row — caller's token; RLS rejects if they don't own lender_org_id.
      const { data: outRow, error: outErr } = await userClient.from("external_loans").insert({
        ...common, org_id: lender_org_id, direction: "out",
        counterparty_name: borrower.name, counterparty_org_id: borrower_org_id, counterparty_contact: borrower.email || null,
      }).select().single();
      if (outErr) return json({ ok: false, error: "not_authorized_for_lender" }, 403);

      // Borrower 'in' mirror — service role.
      await svc.from("external_loans").insert({
        ...common, org_id: borrower_org_id, direction: "in",
        counterparty_name: lender.name, counterparty_org_id: lender_org_id, counterparty_contact: lender.email || null,
      });

      // Heads-up email to the borrowing program (best effort).
      const RESEND = Deno.env.get("RESEND_API_KEY");
      if (RESEND && borrower.email) {
        const dueTxt = common.due_date ? `, due back ${common.due_date}` : " (no return date set)";
        const qtyTxt = qty > 1 ? ` (×${qty})` : "";
        fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: "Theatre4u <hello@theatre4u.org>",
            to: [borrower.email],
            subject: `${lender.name} lent you "${common.item_name}" on Theatre4u`,
            html: `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;color:#20242b"><p>Hi ${borrower.name},</p><p><b>${lender.name}</b> just lent you <b>${common.item_name}</b>${qtyTxt}${dueTxt}.</p><p>It's now on your <b>Borrowed &amp; Lent</b> tab in Theatre4u — nothing you need to do. Reach out to ${lender.name} to arrange pickup and return.</p><p>— Theatre4u</p></div>`,
          }),
        }).catch(() => {});
      }
      return json({ ok: true, loan: outRow });
    }

    // return / reopen / delete — act on the whole group, after proving the caller is a party.
    const gid = body.loan_group_id;
    if (!gid) return json({ ok: false, error: "missing_group" }, 400);
    const { data: mine } = await userClient.from("external_loans").select("id").eq("loan_group_id", gid).limit(1);
    if (!mine || !mine.length) return json({ ok: false, error: "not_a_party" }, 403);

    if (action === "return") {
      await svc.from("external_loans").update({ returned: true, returned_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("loan_group_id", gid);
      return json({ ok: true });
    }
    if (action === "reopen") {
      await svc.from("external_loans").update({ returned: false, returned_at: null, updated_at: new Date().toISOString() }).eq("loan_group_id", gid);
      return json({ ok: true });
    }
    if (action === "delete") {
      await svc.from("external_loans").delete().eq("loan_group_id", gid);
      return json({ ok: true });
    }
    return json({ ok: false, error: "bad_action" }, 400);
  } catch (e) {
    console.error("lend-to-program error:", String(e));
    return json({ ok: false, error: String(e) }, 500);
  }
});
