// Join codes last six months, about a semester plus the start of the next one.
// The database enforces the end date; this only picks it and describes it.
export const JOIN_CODE_MONTHS = 6;
export const JOIN_CODE_WARN_DAYS = 14;

// End of the day six months from now, so "works through June 27" includes June 27.
export function joinCodeExpiry(now = new Date()) {
  const d = new Date(now);
  d.setMonth(d.getMonth() + JOIN_CODE_MONTHS);
  d.setHours(23, 59, 59, 0);
  return d;
}

// "active", "soon" (ends within two weeks) or "expired"
export function joinCodeState(expiresAt, now = new Date()) {
  if (!expiresAt) return "active";
  const left = new Date(expiresAt).getTime() - new Date(now).getTime();
  if (left <= 0) return "expired";
  return left <= JOIN_CODE_WARN_DAYS * 86400000 ? "soon" : "active";
}

export const joinCodeDate = (expiresAt) =>
  expiresAt ? new Date(expiresAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
