# BinTrove household sharing (2026-12-27)

**Status: STAGED, NOT APPLIED.** BinTrove project only (`mdwuholylehviwezmadf`), never the schools project.
Home shares with 2 people, Home Plus and the Move pass with 5, not counting the owner. Free and Starter: none.

## How it works
- The owner makes an invite link on the Account page: one person, 7 days. Only a hash of its secret is stored.
- Whoever opens it signs in, sees whose home it is, and chooses to join. Links are not tied to an email address,
  because BinTrove does not verify addresses at sign-up; the screen tells owners to send a link only to that person.
- People a home is shared with can see, add, edit and delete its bins, items, categories and photos. They can't read
  the home's account row (billing, email, notes), invite, make public links, move rows to another home, or close it.
- If a plan ends or shrinks, the people who joined first stay up to its limit. The rest are paused, not removed.
- Photo scans in a shared home use that home's allowance.

## Release order
1. Run `20261227_home_sharing.sql`. Nothing visible changes: the live site doesn't use it yet.
2. Deploy `supabase/functions/scan-item` to the BinTrove project, `verify_jwt` false. Schools don't need it.
3. Merge the pull request. This deploys all three sites; the school sites' behaviour is unchanged.
4. Check live with two test logins: invite, join, add an item, remove.

Without step 1 the site works as before and shows no sharing card.

## Undo
Revert the merge first, then run `rollback/20261227_home_sharing_rollback.sql`. Shared access ends; owners keep
everything, including items other people added. Who had joined is kept, so running step 1 again brings them back.

## Tests
- `tests/home-sharing-test.sh`: the access rules on a throwaway local Postgres, including strangers and removed people.
- `tests/bintrove/home-sharing.e2e.cjs` (repo root): the screens, against a made-up backend.
- `tests/bintrove/scan-home.check.mjs` (repo root): which home a photo scan is charged to.
