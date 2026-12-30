-- Read-only. Of the homes that saw the one-button first screen, how many reached each step. Leaves out our own
-- accounts and the paid testers (Userbrain). Our own are listed by id, because none of them is flagged is_internal
-- on the live database (checked Dec 30 2026). Add any new test home of ours to the list, or flag it.
with ours(id) as (values
  ('cdb3e960-779f-4010-845e-feb92f81599b'::uuid),
  ('dfe32d09-a709-4b16-8800-28c7e744490a'::uuid),
  ('9bc95b31-b568-4b83-890f-5044cca56c6e'::uuid),
  ('9a9e76b4-ecde-4223-831e-08de728bc001'::uuid),
  ('e99b54bb-9990-41b6-899e-df5f42a0160f'::uuid),
  ('84330464-a445-4854-8db8-13a24043b88b'::uuid),
  ('2146e88a-3c68-4eb0-9ae1-d9f2717a62de'::uuid)
), homes as (
  select f.org_id from public.first_steps f join public.orgs o on o.id = f.org_id
  where f.step = 'first_screen_shown' and not coalesce(o.is_internal, false) and lower(coalesce(o.email, '')) not like '%@bintrove.com'
    and f.org_id not in (select id from ours)
    and not exists (select 1 from public.signup_events s where s.org_id = f.org_id and s.utm_source = 'userbrain')
)
select w.step, count(f.org_id) as homes
from unnest(array['first_screen_shown', 'camera_opened', 'library_opened', 'practice_opened', 'photo_chosen', 'scan_failed', 'scan_stopped', 'list_shown', 'list_closed',
  'items_saved', 'type_instead', 'form_closed', 'looked_around', 'bin_made', 'bin_ask_shown', 'bin_ask_no', 'reminder_asked']) with ordinality w(step, n)
left join public.first_steps f on f.step = w.step and f.org_id in (select org_id from homes)
group by w.step, w.n order by w.n;
