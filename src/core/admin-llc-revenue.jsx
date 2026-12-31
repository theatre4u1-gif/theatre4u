// Artstracker LLC revenue table: one total, one line per brand. Used by Money, Pulse and Admin Hub > Payments.
import React from "react";
import { revenueLines, pacificMonth, monthBefore } from "../lib/llc-revenue.js";

const money = (c) => (c < 0 ? "-$" : "$") + (Math.abs(c || 0) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = (iso) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const th = { textAlign: "right", fontSize: 11, fontWeight: 800, color: "#8a8272", textTransform: "uppercase", letterSpacing: .5, padding: "8px 10px", borderBottom: "1px solid #e6e0d6" };
const td = { textAlign: "right", fontSize: 13, color: "#3a3a3a", padding: "9px 10px", borderBottom: "1px solid #f0ece3" };
const box = { overflowX: "auto", border: "1px solid #e6e0d6", borderRadius: 10 };
const left = { textAlign: "left" };

export function LlcRevenueTable({ data }) {
  const cur = pacificMonth(), prev = monthBefore(cur), year = cur.slice(0, 4);
  const cols = [["This month", (m) => m === cur], ["Last month", (m) => m === prev], [year, (m) => m.startsWith(year)], ["All time", () => true]]
    .map(([label, pick]) => ({ label, ...revenueLines(data?.months, pick) }));
  const brands = Object.keys(cols[3].by);
  return (
    <div>
      <div style={box}>
        <table style={{ width: "100%", borderCollapse: "collapse", background: "#fff" }}>
          <thead><tr><th style={{ ...th, ...left }}>Brand</th>{cols.map(c => <th key={c.label} style={th}>{c.label}</th>)}</tr></thead>
          <tbody>
            {brands.map(b => <tr key={b}><td style={{ ...td, ...left }}>{b}</td>{cols.map(c => <td key={c.label} style={td}>{money(c.by[b])}</td>)}</tr>)}
            <tr style={{ background: "#faf7f1" }}><td style={{ ...td, ...left, fontWeight: 800 }}>Artstracker LLC total</td>{cols.map(c => <td key={c.label} style={{ ...td, fontWeight: 800, color: "#1a7f37" }}>{money(c.total)}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 12, color: "#9a9284", marginTop: 6 }}>Card payments through Stripe, after refunds and before card fees. {data?.updated_at ? "Updated " + when(data.updated_at) + ", once a day." : "Not filled in yet."}</div>
    </div>
  );
}

export function LlcPaymentsTable({ rows }) {
  return (
    <div style={box}>
      <table style={{ width: "100%", borderCollapse: "collapse", background: "#fff" }}>
        <thead><tr><th style={{ ...th, ...left }}>Date</th><th style={{ ...th, ...left }}>Brand</th><th style={{ ...th, ...left }}>Program</th><th style={{ ...th, ...left }}>Type</th><th style={th}>Amount</th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td style={{ ...td, ...left }} colSpan={5}>No payments yet.</td></tr>}
          {rows.map((p, i) => (
            <tr key={i}><td style={{ ...td, ...left }}>{when(p.at)}</td><td style={{ ...td, ...left }}>{p.brand}</td><td style={{ ...td, ...left }}>{p.org_name || "—"}</td><td style={{ ...td, ...left }}>{p.kind === "charge" ? "Payment" : p.kind.replace(/_/g, " ")}</td><td style={{ ...td, fontWeight: 700, color: p.amount_cents < 0 ? "#c0392b" : "#1a7f37" }}>{money(p.amount_cents)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
