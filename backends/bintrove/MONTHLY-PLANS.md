# BinTrove monthly plans

Starter $3, Home $7 and Home Plus $10 a month, beside the yearly $24, $59 and $89. Move stays $29 once. Bob asked for this on Dec 29, 2026.

## How it works
- A home with no subscription buys through a Stripe payment link, monthly or yearly.
- A paying home never sees those links, because buying again would start a second subscription. The `home-plan` function moves the subscription it already has. Stripe works out the price, the person sees it, and only that amount is charged. If the card is refused, the plan stays as it was.
- Moves are to a bigger plan, or from monthly to yearly. For anything smaller, cancel, keep the plan until it ends, then pick again.
- **Manage or cancel** opens Stripe's own billing page, which cancels at the end of the paid period. There was no cancel button in BinTrove before this.
- The monthly prices are on their own Stripe products. BINNEW20 is limited to the yearly product, so it can't discount them, and the monthly links don't accept codes.

## In Stripe (live, created Dec 29, 2026)
| Plan | Product | Price | Payment link (created switched off) |
|---|---|---|---|
| Starter | prod_VtsccoUCfpy1pm | price_1Us4raBRkceXoRsJBdDiCYMs | plink_1Us4sFBRkceXoRsJOlwV1elB |
| Home | prod_VtscDyYPVXmHQ4 | price_1Us4raBRkceXoRsJmFgiGE7T | plink_1Us4sFBRkceXoRsJta1JuzMz |
| Home Plus | prod_Vtsc9yLl27rMsJ | price_1Us4rbBRkceXoRsJb9hkblu7 | plink_1Us4sGBRkceXoRsJpyKhmXXa |

## Release, in this order
1. Terms: Bob chose the drafted wording on Dec 29, 2026, without attorney review, and it is in this change (sections 4 and 4a in `src/core/legal.js`). New homes are recorded as accepting version `2026-12`. To settle before release: section 13 promises that updated Terms are posted "with a new date" (BinTrove's show no date today) and at least 14 days notice of material changes.
2. Deploy `stripe-webhook` to **both** projects, pinned to the reviewed commit, `verify_jwt` false. The schools handler must know the new prices too, or it would treat a BinTrove payment as an unknown one of its own. Check that an unsigned request still gets a 400.
3. Deploy `close-home` and the new `home-plan` to BinTrove only, pinned the same way. Without the new `close-home`, a monthly plan that the home didn't record would not be found and canceled. Check that a request with no sign-in gets a 401.
4. Switch the three payment links on.
5. Merge the site change.
6. On a test home, buy Starter monthly, switch to Home monthly, open **Manage or cancel**, cancel, then refund. This is the first real use of `home-plan`, so do it before telling anyone.

## Undo
Switch the three links off and revert the merge. Leave the functions as they are: they still handle the yearly plans, and anyone who bought monthly needs them.

## Tests
- `node tests/bintrove/home-plan.check.mjs`, `receipt-brand.check.mjs`, `close-home.check.mjs`
- `tests/bintrove/monthly-plans.e2e.cjs` and `tests/promo/sale.e2e.cjs` in a browser
- `src/core/plans.test.js` checks that the prices agree everywhere they are listed
