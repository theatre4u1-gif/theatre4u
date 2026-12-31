// post-to-facebook — RETIRED.
// An early tool for posting updates, last used in May 2026. Nothing calls it now.
// It answers every request with 410 Gone. It reads no data, uses no secrets and sends nothing.
// Don't bring the old version back. A new tool like it should need a signed-in admin.
Deno.serve(() => new Response("gone", { status: 410 }));
