# BinTrove Move pass ($29, 30 days): off the shelf, and how to bring it back

Status Dec 27, 2026: the offer is hidden (`BINTROVE_LINKS.move` is empty). The fix below is written and tested locally. Nothing has been run or deployed.

## What was wrong
1. The BinTrove database rule `orgs_home_plan_check` allows only free, starter, home and home_plus, so a paid pass could not be saved.
2. The payment handler ignored that refusal and sent the normal "NEW PAYMENT" alert.
3. Nothing ever ended a pass. The code comment described a daily job, but none exists.
4. The offer was also shown to Starter and Home subscribers. They would have paid and received nothing.
5. A yearly plan without a Stripe subscription (comped) would have been replaced by the pass, then dropped to Free.
6. One-time checkouts often have no Stripe customer, and the handler would have blanked a saved customer id.

## To bring it back, in this order
1. Run `staged-sql/20261227_move_pass.sql` in the BinTrove SQL editor (project `mdwuholylehviwezmadf`).
2. Compare the live BinTrove `stripe-webhook` with `supabase/functions/stripe-webhook/index.ts`. The Move pass block should be the only difference. Deploy it to BinTrove only, with `verify_jwt` off, and confirm an unsigned request still gets a 400.
3. Buy one pass on a test home, check that the plan, the end date and the alert are right, then refund it and set the home back to Free. A refund does not end a pass by itself.
4. Restore the link in `src/core/plans.js` and release the site. If the Stripe payment link was switched off, switch it back on first.

Stripe sends the buyer back to bintrove.com. Someone signed in at app.bintrove.com lands on a signed-out page, so point the link at https://app.bintrove.com/?paid=1 like the yearly links.

## Undo
- Site: revert the commit. Put the offer away first if undoing anything else.
- Database: `staged-sql/rollback/20261227_move_pass_rollback.sql`. It stops, changing nothing, if anyone holds a pass.
- Payment handler: redeploy the previous version. Before step 1 is undone, or after, the new version is still safe: it reports a refused save instead of hiding it.

## Tests
- `staged-sql/tests/move-pass-test.sh` (throwaway local Postgres; the scheduler is a stand-in)
- `node tests/bintrove/move-pass-webhook.check.mjs` (real handler code, made-up signed events)
- `tests/promo/sale.e2e.cjs`; with `MOVE_ON=1` and the link restored it checks that only free homes see the offer
