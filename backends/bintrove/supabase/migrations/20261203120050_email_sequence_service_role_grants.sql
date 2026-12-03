-- BinTrove ONLY. Fix-forward for 20261203120000, applied 2026-12-03 during rollout: this project
-- does not auto-grant new public tables to service_role (existing tables all have explicit
-- grants), so the edge functions could not read/write the new tracking tables.
-- Server role only; anon/authenticated stay revoked.
grant select, insert, update on public.email_sequence to service_role;
grant select, insert, update on public.team_welcome_log to service_role;
