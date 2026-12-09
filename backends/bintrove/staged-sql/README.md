# BinTrove staged SQL — bin linking (2026-12-09)

**Status: STAGED, NOT APPLIED.** Applying it needs Bob's explicit yes. It runs on the BinTrove
Supabase project only (`mdwuholylehviwezmadf`), never the schools project. The script refuses
to run if the database has any non-home orgs.

These files are deliberately outside any `supabase/migrations` folder so `supabase db push`
can never pick them up.

| File | What it is |
|---|---|
| `20261209_bin_link_preview.sql` | Read-only dry run that counts what the backfill would change. |
| `20261209_bin_link_backfill.sql` | Backs up the values it will change; tags home bins/items `vertical='home'`; links items to a bin when their old text location matches exactly one bin name or label code; sets the `vertical` column defaults to `'home'`. |
| `rollback/20261209_bin_link_backfill_rollback.sql` | Restores the backed-up values and the old defaults. Keeps any bin a user picked after the backfill. |
| `tests/backfill-test.sh` | Runs preview, backfill and rollback against a throwaway local Postgres 16 with synthetic data. |

Live preview on 2026-12-09 (read-only): 0 bins to tag, 1 item to tag `home`, **0 items would be
linked** (none of the 11 text locations match a bin), 0 ambiguous. In other words, the backfill
recovers no links today. Its lasting value is the `'home'` column defaults, which stop any
future code path from saving BinTrove rows as `theatre` or with no vertical. The app changes
on this branch already save `vertical='home'` explicitly, so the backfill is optional.

## Storage places: rooms › racks › bins (2026-12-09) — STAGED, NOT APPLIED

`20261209_storage_places.sql` (BinTrove project only; aborts if any non-home org exists):
- Adds `storage_locations.parent_id` (the room/rack this sits in, same household, `on delete set null`) and `parent_slot` (rack slot such as `B-3`).
- Guard trigger `bintrove_place_guard`: same household only; rooms are top level; racks go in rooms; bins go in rooms or racks; no loops; a room or rack that holds things can't become a bin. Errors start with `BINTROVE_PLACE:`.
- Plan limit: only bins count toward 3/10/30 (Bob, 2026-12-09). Rooms and racks are unlimited. Turning a room or rack into a bin later is also checked against the limit.
- Items are unchanged (still `items.location_id`).

Order: apply the migration **before** merging the frontend PR (the frontend also works without it and simply hides the place features).
Rollback: `rollback/20261209_storage_places_rollback.sql` saves every link to `_bt_places_backup_20261209` (RLS on), drops the columns and triggers, and restores the original cap rule. No rooms, bins or items are deleted.
Test: `tests/places-test.sh` (throwaway local Postgres 16, synthetic data) — 28/28 pass, including "adding an item still works after the migration" (review finding 1).
