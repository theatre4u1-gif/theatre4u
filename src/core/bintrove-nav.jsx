// The line under "My Bins" in the BinTrove menu: how many bins, then how many items.
import React, { useState, useEffect } from "react";
import { SB } from "./supabase.js";
import { BINS_CHANGED, menuCounts } from "./bin-link.js";

export function BinsAndItems({ orgId, items, page }) {
  const [bins, setBins] = useState(null); // null until known, so it never claims "0 bins" by mistake
  useEffect(() => { setBins(null); }, [orgId]);
  useEffect(() => {
    if (!orgId) return;
    let latest = 0;
    const read = async () => {
      const mine = ++latest;
      try {
        const { count: n, error } = await SB.from("storage_locations").select("id", { count: "exact", head: true }).eq("org_id", orgId);
        if (mine === latest && !error && n != null) setBins(n);
      } catch (e) { /* keep the last number */ }
    };
    read();
    window.addEventListener(BINS_CHANGED, read);
    return () => { latest = -1; window.removeEventListener(BINS_CHANGED, read); };
  }, [orgId, page]);
  const text = menuCounts(bins, items);
  return text ? <span data-testid="bt-menu-counts" style={{ display: "block", fontSize: 12, fontWeight: 600, lineHeight: 1.3, marginTop: 1, color: "rgba(255,255,255,.65)" }}>{text}</span> : null;
}
