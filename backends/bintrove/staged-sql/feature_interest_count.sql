-- Read-only. How many homes saw the Garage Sale Bin card, and what they said. Leaves out our own accounts
-- (flagged ones, and the demo home, which isn't flagged) and the paid testers (Userbrain). "Saw" means at least half the card came on screen. A home that answered but whose "seen" didn't save still counts as shown.
select count(distinct f.org_id)                                   as homes_shown,
       count(distinct f.org_id) filter (where f.answer = 'want')  as want_it,
       count(distinct f.org_id) filter (where f.answer = 'no')    as no_thanks
from public.feature_interest f
join public.orgs o on o.id = f.org_id
where f.feature = 'garage_sale_bin' and not coalesce(o.is_internal, false) and lower(coalesce(o.email, '')) <> 'demo@bintrove.com'
  and not exists (select 1 from public.signup_events s where s.org_id = f.org_id and s.utm_source = 'userbrain');
