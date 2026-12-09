-- Rollback for 20261209_bin_link_backfill.sql (BinTrove project only).
-- Restores the exact previous values from the backup table and the previous column defaults.
-- An item's bin link is only undone if it still points at the bin the backfill chose, so bins
-- users picked themselves after the backfill are kept.
begin;

update public.storage_locations s set vertical = b.old_vertical
from public._bt_bin_link_backup_20261209 b
where b.tbl = 'storage_locations' and b.row_id = s.id;

update public.items i set vertical = b.old_vertical
from public._bt_bin_link_backup_20261209 b
where b.tbl = 'items' and b.row_id = i.id;

update public.items i set location_id = b.old_location_id
from public._bt_bin_link_backup_20261209 b
where b.tbl = 'items' and b.row_id = i.id
  and i.location_id is not distinct from b.new_location_id;

alter table public.items alter column vertical set default 'theatre';  -- value before 2026-12-09
alter table public.storage_locations alter column vertical drop default; -- had none before

drop table public._bt_bin_link_backup_20261209;
commit;
