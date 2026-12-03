-- separate migration because a new enum value can't be used in the same transaction
alter type public.report_reason add value if not exists 'not_from_event';
