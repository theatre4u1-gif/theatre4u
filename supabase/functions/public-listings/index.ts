// Entry point: wires the handler to the real database, email provider and clock.
// Deploy with verify_jwt = false (the widget calls it logged out from any website):
//   supabase functions deploy public-listings --no-verify-jwt
// Secrets used (names only): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY,
// optional WIDGET_IP_SALT (salt for the visitor-address hash; set it to keep the
// hash independent of service-key rotation).
import { clientIp, handle } from "./handler.ts";

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SVC = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND = Deno.env.get("RESEND_API_KEY") ?? "";
const SALT = Deno.env.get("WIDGET_IP_SALT") || SVC.slice(-16);

const deps = {
  db: (path: string, init: RequestInit = {}) => fetch(`${SB_URL}/rest/v1/${path}`, {
    ...init, headers: { apikey: SVC, Authorization: `Bearer ${SVC}`, ...(init.headers || {}) } }),
  sendEmail: async (m: Record<string, unknown>) => {
    if (!RESEND) return false;
    const r = await fetch("https://api.resend.com/emails", { method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${RESEND}` }, body: JSON.stringify(m) });
    if (!r.ok) console.error("resend error", r.status);
    return r.ok;
  },
  hash: async (s: string) => {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s + "|" + SALT));
    return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
  },
  now: () => Date.now(),
};

Deno.serve((req) => handle(req, deps, clientIp(req.headers)));
