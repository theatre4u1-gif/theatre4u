-- ROLLBACK for 20261203120100: restores the trigger and sweep bodies as deployed on 2026-12-03
-- (no x-internal-secret header). BinTrove only.
-- ORDER MATTERS (Quality F1): apply this ONLY AFTER signup-notify has been rolled back to the
-- baseline (v11) code. With v12 still live, header-less calls get 401 and welcomes pause.
-- The sweep's EXECUTE revoke is intentionally KEPT: re-granting PUBLIC would reopen an anon
-- REST entry point, and pg_cron (postgres) does not need it.

create or replace function public.trigger_signup_notify()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $function$
DECLARE v_is_team_member boolean;
BEGIN
  SELECT COALESCE((raw_user_meta_data->>'is_team_member')::boolean,false) INTO v_is_team_member
  FROM auth.users WHERE id = NEW.id;
  IF NOT v_is_team_member THEN
    INSERT INTO public.signup_notifications (org_id, org_name, org_email, plan, notified)
    VALUES (NEW.id, NEW.name, NEW.email, NEW.plan, false)
    ON CONFLICT (org_id) DO NOTHING;
  END IF;
  BEGIN
    PERFORM net.http_post(
      url := 'https://mdwuholylehviwezmadf.supabase.co/functions/v1/signup-notify',
      body := jsonb_build_object('org_id', NEW.id::text, 'org_email', NEW.email,
        'is_team_member', v_is_team_member, 'team_org_name', NEW.name,
        'team_role', COALESCE((SELECT role FROM org_members WHERE user_id = NEW.id ORDER BY joined_at DESC LIMIT 1),'crew')),
      headers := '{"Content-Type":"application/json"}'::jsonb,
      timeout_milliseconds := 15000);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'signup-notify http_post failed (durable row kept): %', SQLERRM;
  END;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'signup-notify trigger failed: %', SQLERRM; RETURN NEW;
END
$function$;

create or replace function public.sweep_pending_signup_notifications()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $function$
declare
  r record;
begin
  insert into public.signup_notifications (org_id, org_name, org_email, plan, notified, created_at)
  select o.id, o.name, o.email, o.plan, false, o.created_at
  from orgs o
  left join signup_notifications sn on sn.org_id = o.id
  where sn.org_id is null
    and o.created_at > now() - interval '2 days'
    and coalesce(
          (select (u.raw_user_meta_data->>'is_team_member')::boolean
           from auth.users u where u.id = o.id),
          false) = false
  on conflict (org_id) do nothing;

  for r in
    select sn.org_id, o.email
    from signup_notifications sn
    join orgs o on o.id = sn.org_id
    where sn.notified = false
      and sn.created_at < now() - interval '2 minutes'
    limit 25
  loop
    perform net.http_post(
      url     := 'https://mdwuholylehviwezmadf.supabase.co/functions/v1/signup-notify',
      body    := jsonb_build_object(
        'org_id',         r.org_id::text,
        'org_email',      r.email,
        'is_team_member', false
      ),
      headers := '{"Content-Type":"application/json"}'::jsonb,
      timeout_milliseconds := 15000
    );
  end loop;
end;
$function$;

