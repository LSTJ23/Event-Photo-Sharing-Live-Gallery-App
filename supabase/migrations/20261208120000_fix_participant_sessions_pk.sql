-- DEPRECATED: Do not use - contains bugs that cause 500 errors
-- Use migration 20261208120300 instead
-- This migration is kept for historical reference only

-- The bugs in this migration:
-- 1. Uses ON CONFLICT (event_id, participant_id) for a PRIMARY KEY(participant_id) table
--    This targets the wrong constraint and causes conflicts
-- 2. Missing email normalization in join_event_guest() function
-- 3. Uses DISTINCT ON without proper ordering guarantees

begin;
  -- This migration is deprecated and should not be applied
  raise exception 'This migration is deprecated. Use 20261208120300 instead.';
commit;

