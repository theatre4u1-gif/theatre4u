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

# BinTrove staged SQL: remove closed accounts (2026-12-27)

**Status: STAGED, NOT APPLIED.** Applying it needs Bob's explicit yes. BinTrove project only.

| File | What it is |
|---|---|
| `20261227_close_home_job.sql` | Daily job `bintrove-remove-closed-homes` (10:20 UTC) that asks the `close-home` function to remove homes closed 29 or more days ago. |
| `rollback/20261227_close_home_job_rollback.sql` | Removes the job. It can't bring back homes that were already removed. |

Order: merge, deploy `close-home` pinned to the merge commit (`verify_jwt` false), call `purge`
once with `dry_run`, then apply this file. Until it is applied, closed homes stay hidden and can
be reopened, but nothing is removed.

# BinTrove staged SQL: Garage Sale Bin interest (2026-12-29)

**Status: APPLIED December 30, 2026** (migration `feature_interest`), on Bob's yes. BinTrove project only.

| File | What it is |
|---|---|
| `20261229_feature_interest.sql` | A table with one row per home and answer (seen, want, no). Owners can add and read their own; nobody else can. |
| `feature_interest_count.sql` | Read-only count, leaving out our own accounts and the paid testers. |
| `rollback/20261229_feature_interest_rollback.sql` | Removes the table and its answers. The card hides itself without it. |
| `tests/feature-interest-test.sh` | Tests all three on a throwaway local Postgres. |

The website can be released before or after: the card stays hidden until the table exists.

# BinTrove staged SQL: first photo steps and weekend reminder (2026-12-30)

**Status: STAGED, NOT APPLIED.** Applying any of it needs Bob's explicit yes. BinTrove project only.

| File | What it is |
|---|---|
| `20261230_first_steps.sql` | One row per home and simple step, such as `camera_opened`. No photos and no names. |
| `first_steps_count.sql` | Read-only count of how many new homes reached each step, without our own accounts or the paid testers. |
| `20261230_weekend_reminders.sql` | One reminder per home, set by the "Remind me this weekend" button. Lets `email_sequence` hold number 0, so follow-ups wait two days after a reminder. |
| `20261230_weekend_reminder_job.sql` | Saturday and Sunday job that calls the `weekend-reminder` function. |
| `rollback/20261230_*_rollback.sql` | Undo for each. Remove the job before the reminders table. |
| `tests/first-photo-test.sh` | Tests the two tables on a throwaway local Postgres. |

Order: `20261230_first_steps.sql` first, so no step is missed; merge (the website works without any of this); deploy
`weekend-reminder` pinned to the merge commit (`verify_jwt` false); the job; and last
`20261230_weekend_reminders.sql`, because the button appears as soon as that table exists. Then call
the function once with `dry_run`.

# BinTrove staged SQL: item numbers past 999 (2026-12-31)

**Status: APPLIED December 31, 2026 (Pacific)** (migration `fix_item_display_id_past_999`), on Bob's yes. BinTrove project only.

| File | What it is |
|---|---|
| `20261231_item_numbers_past_999.sql` | Lets new items be numbered 1000 and up. Before, an add could time out once a home passed 999 items (only Home Plus and the Move pass allow that many). Existing items keep their numbers. |
| `rollback/20261231_item_numbers_past_999_rollback.sql` | Puts back the function exactly as it was live on Dec 31 2026. |
| `tests/item-numbers-test.sh` | Tests both on a throwaway local Postgres. |

Before applying: `md5(pg_get_functiondef(...))` of the live function should be `e876994f3227b910014c3e8491fb785f`.
After: `d94960c4b696f3b02d64f6f05df6d411`. No website change is needed.
