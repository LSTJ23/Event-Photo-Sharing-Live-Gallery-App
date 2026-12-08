-- DEPRECATED: Use migration 20261208120300 instead
-- This version has incomplete auth_user_id handling in ON CONFLICT
-- The comprehensive fix migration 20261208120300 handles all edge cases correctly

begin;
  -- This migration is deprecated and should not be applied
  raise exception 'This migration is deprecated. Use 20261208120300 instead.';
commit;

