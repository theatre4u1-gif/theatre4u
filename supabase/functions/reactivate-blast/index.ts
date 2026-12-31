// reactivate-blast — RETIRED.
// This was a one-time email, sent in October 2026. Its job is done and nothing calls it.
// It answers every request with 410 Gone. It reads no data, uses no secrets and sends nothing.
// The email_sequence rows it wrote (email_num 99) stay as the record of who was emailed.
// For another one-time email, write a new function that needs a signed-in admin or a server-only
// secret, with no default value in the code. Don't bring the old version back.
Deno.serve(() => new Response("gone", { status: 410 }));
