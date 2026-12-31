-- Undoes 20261229_feature_interest.sql. The card disappears at once. This deletes the answers: run
-- feature_interest_count.sql first and keep the numbers.
drop table if exists public.feature_interest;
