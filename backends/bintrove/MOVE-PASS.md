# BinTrove Move pass ($29, 30 days): repair

Status Dec 27, 2026: Bob chose to keep the offer on sale while it is repaired. The repair is written and tested locally. Until step 1 below runs, a buyer is charged and gets nothing.

## What was wrong
1. The BinTrove database rule `orgs_home_plan_check` allows only free, starter, home and home_plus, so a paid pass could not be saved.
2. The payment handler ignored that refusal and sent the normal "NEW PAYMENT" alert.
3. Nothing ever ended a pass. The code comment described a daily job, but none exists.
4. The offer was also shown to Starter and Home subscribers. They would have paid and received nothing.
5. A yearly plan without a Stripe subscription (comped) would have been replaced by the pass, then dropped to Free.
6. One-time checkouts often have no Stripe customer, and the handler would have blanked a saved customer id.

## Release steps
1. Run `staged-sql/20261227_move_pass.sql` in the BinTrove SQL editor (project `mdwuholylehviwezmadf`). From here a paid pass is delivered and ends on time, even with the old payment handler.
2. Compare the whole live BinTrove `stripe-webhook` with `supabase/functions/stripe-webhook/index.ts`. The Move pass block should be the only difference. Deploy it to BinTrove only, with `verify_jwt` off, and confirm an unsigned request still gets a 400.
3. Merge the site change: only free homes see the offer. It is safe before or after steps 1 and 2.
4. Buy one pass on a test home, check that the plan, the end date and the alert are right, then refund it and set the home back to Free. A refund does not end a pass by itself.

If someone buys before step 1, the only sign is a "NEW PAYMENT ... BinTrove Move" email. Check their plan by hand.

Stripe sends the buyer back to bintrove.com. Someone signed in at app.bintrove.com lands on a signed-out page, so point the link at https://app.bintrove.com/?paid=1 like the yearly links.

## Undo
- Site: revert the commit.
- Payment handler: redeploy the previous version.
- Database: `staged-sql/rollback/20261227_move_pass_rollback.sql`. It stops, changing nothing, if anyone holds a pass. Switch the offer off first, because the pass can't be delivered without this rule.

## Tests
- `staged-sql/tests/move-pass-test.sh` (throwaway local Postgres; the scheduler is a stand-in)
- `node tests/bintrove/move-pass-webhook.check.mjs` (real handler code, made-up signed events)
- `tests/promo/sale.e2e.cjs` (free homes see the offer, subscribers don't)
