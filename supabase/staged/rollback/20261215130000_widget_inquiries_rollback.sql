-- Removes the widget request-form rate-limit log. The form stops working until
-- the table is restored (the edge function returns an error instead of sending).
begin;
drop table if exists public.widget_inquiries;
commit;
