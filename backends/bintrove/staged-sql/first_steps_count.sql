-- Read-only. Of the homes that saw the one-button first screen, how many reached each step. Leaves out our own
-- accounts (flagged ones, and the demo home, which isn't flagged) and the paid testers (Userbrain).
with homes as (
  select f.org_id from public.first_steps f join public.orgs o on o.id = f.org_id
  where f.step = 'first_screen_shown' and not coalesce(o.is_internal, false) and lower(coalesce(o.email, '')) <> 'demo@bintrove.com'
    and not exists (select 1 from public.signup_events s where s.org_id = f.org_id and s.utm_source = 'userbrain')
)
select w.step, count(f.org_id) as homes
from unnest(array['first_screen_shown', 'camera_opened', 'library_opened', 'practice_opened', 'photo_chosen', 'scan_failed', 'list_shown', 'list_closed',
  'items_saved', 'type_instead', 'form_closed', 'looked_around', 'bin_made', 'bin_ask_shown', 'bin_ask_no', 'reminder_asked']) with ordinality w(step, n)
left join public.first_steps f on f.step = w.step and f.org_id in (select org_id from homes)
group by w.step, w.n order by w.n;
