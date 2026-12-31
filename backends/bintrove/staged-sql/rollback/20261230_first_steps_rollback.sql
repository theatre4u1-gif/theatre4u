-- Undoes 20261230_first_steps.sql. Steps stop being kept at once; the website carries on as normal.
-- This deletes the steps: run first_steps_count.sql first and keep the numbers.
drop table if exists public.first_steps;
