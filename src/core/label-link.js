// Pre-printed QR labels: link one to an item, or unlink an item's labels. The label table is read-only
// to programs, so both go through database functions that check the caller, the label and the item.
// `ok` is true only when the database says the link was saved; an update that matches no row is not an error.
import { SB } from "./supabase.js";

const UNSURE = "We couldn't confirm that this was saved. Check your connection and try again.";

async function run(fn, args) {
  const { data, error } = await SB.rpc(fn, args);
  if (error || !data) { console.error(fn + ":", error?.message || "no answer"); return { ok: false, message: UNSURE }; }
  return data.ok === true ? data : { ok: false, reason: data.reason, message: data.error || UNSURE };
}

export const linkLabel = (code, orgId, itemId) => run("claim_label_to_item", { p_code: code, p_org_id: orgId, p_item_id: itemId });
export const unlinkLabels = (orgId, itemId) => run("unlink_item_labels", { p_org_id: orgId, p_item_id: itemId });
