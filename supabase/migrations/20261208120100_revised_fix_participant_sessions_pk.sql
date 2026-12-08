-- DEPRECATED: Do not use - contains the ON CONFLICT bug
-- Use migration 20261208120300 instead
-- This migration is kept for historical reference only

-- The bug:
-- Uses ON CONFLICT (event_id, participant_id) instead of ON CONFLICT (participant_id)
-- This targets the wrong constraint for the PRIMARY KEY

begin;
  -- This migration is deprecated and should not be applied
  raise exception 'This migration is deprecated. Use 20261208120300 instead.';
commit;

