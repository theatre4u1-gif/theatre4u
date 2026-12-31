// Reading and saving who would use a feature BinTrove hasn't built yet (table feature_interest).
const FEATURE = "garage_sale_bin";

// The home's earlier answers, or null when they can't be read.
export async function readInterest(sb, orgId) {
  try {
    const { data, error } = await sb.from("feature_interest").select("answer").eq("org_id", orgId).eq("feature", FEATURE);
    return error || !Array.isArray(data) ? null : data.map((r) => r.answer);
  } catch (e) { return null; }
}

// Saves "seen", "want" or "no". True when it is on record, including from an earlier tap.
export async function saveInterest(sb, orgId, answer) {
  try {
    const { error } = await sb.from("feature_interest").insert({ org_id: orgId, feature: FEATURE, answer });
    return !error || error.code === "23505";
  } catch (e) { return false; }
}
