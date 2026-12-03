-- Dummy data from the "[STSWENG] Dummy Data" workbook.
--
-- Nothing runs this automatically on the hosted project. Run it yourself with
-- `npm run seed` in backend/ (which also uploads the photos), or paste it into
-- the Supabase SQL editor. Locally, `supabase db reset` loads it.
--
-- Safe to re-run: every seed row has a fixed id starting with 5eed, so running
-- it again resets those rows to the values below instead of duplicating them.
-- Rows not created here are never touched. `npm run seed:clean` removes it all.
--
-- Every staff account's password is Password123!
-- Animo Christmas Party's times are relative to now(), so it is always ongoing
-- right after seeding.
begin;

-- Seed ids look like 5eed0002-0000-4000-8000-000000000001 (kind 2 = events, row 1).
-- 1 staff, 2 events, 3 participants, 4 photos, 5 reports, 6 report entries.
create or replace function pg_temp.sid(kind int, n int) returns uuid
language sql immutable strict as $$
  select format('5eed%s-0000-4000-8000-%s', lpad(kind::text, 4, '0'), lpad(n::text, 12, '0'))::uuid
$$;

-- Staff -----------------------------------------------------------------------

create temp table seed_staff on commit drop as
select pg_temp.sid(1, n) as id, email, full_name, organization_name,
  role::public.user_role as role, is_active, must_change_password,
  pg_temp.sid(1, created_by) as created_by
from (values
  (1, 'andrea.reyes@gmail.com',        'Andrea Reyes',      'DLSU Student Council',           'organizer', true,  true,  null::int),
  (2, 'miguel.santos@dlsu.edu.ph',     'Miguel Santos',     'La Salle Computer Society',      'organizer', true,  false, null),
  (3, 'bianca.lim@gmail.com',          'Bianca Lim',        'Harlequin Theatre Guild',        'organizer', true,  false, null),
  (4, 'patricia.gonzales@dlsu.edu.ph', 'Patricia Gonzales', 'DLSU Office of Student Affairs', 'admin',     true,  false, null),
  (5, 'rafael.villanueva@gmail.com',   'Rafael Villanueva', 'DLSU Chess Club',                'organizer', false, false, 4)
) v(n, email, full_name, organization_name, role, is_active, must_change_password, created_by);

do $$
declare
  taken text;
begin
  if not exists (
    select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
    where t.typname = 'report_reason' and e.enumlabel = 'not_from_event'
  ) then
    raise exception 'The seed needs the not_from_event report reason. Apply the latest migrations first.';
  end if;

  select string_agg(u.email, ', ') into taken
  from auth.users u join seed_staff s on lower(u.email) = s.email
  where u.id <> s.id;
  if taken is not null then
    raise exception 'These seed emails already belong to real accounts: %', taken;
  end if;
end $$;

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', email,
  extensions.crypt('Password123!', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', full_name),
  now(), now(), '', '', '', ''
from seed_staff
on conflict (id) do update set
  email = excluded.email,
  encrypted_password = excluded.encrypted_password,
  email_confirmed_at = coalesce(auth.users.email_confirmed_at, excluded.email_confirmed_at),
  updated_at = now();

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select id::text, id, jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true),
  'email', now(), now(), now()
from seed_staff
on conflict (provider_id, provider) do update set identity_data = excluded.identity_data, updated_at = now();

insert into public.staff_users (id, email, full_name, organization_name, role, is_active, must_change_password, created_by)
select id, email, full_name, organization_name, role, is_active, must_change_password, created_by
from seed_staff
on conflict (id) do update set
  email = excluded.email,
  full_name = excluded.full_name,
  organization_name = excluded.organization_name,
  role = excluded.role,
  is_active = excluded.is_active,
  must_change_password = excluded.must_change_password,
  created_by = excluded.created_by;

-- Events ----------------------------------------------------------------------
-- Status follows the dates, like refresh_event_statuses(). Archived events are
-- skipped by that job, so they are set to ended here.

insert into public.events (
  id, organizer_id, name, location, hashtag, start_at, end_at, status,
  photo_capacity, share_slug, share_link_active, archived_at
)
select pg_temp.sid(2, n), pg_temp.sid(1, organizer), name, location, hashtag, start_at, end_at,
  case
    when archived_at is not null or now() > end_at then 'ended'
    when now() >= start_at then 'ongoing'
    else 'upcoming'
  end::public.event_status,
  photo_capacity, share_slug, true, archived_at
from (values
  (1, 1, 'Animo Christmas Party', 'Henry Sy Sr. Hall Grounds', 'AnimoChristmas',
     now() - interval '3 hours', now() + interval '12 hours', 300, 'animo-christmas-party', null::timestamptz),
  (2, 2, 'LSCS Tech Talk 2026', 'Gokongwei Hall, Room 304', 'LSCSTechTalk',
     '2026-12-12 13:00:00+08'::timestamptz, '2026-12-12 17:00:00+08'::timestamptz, 150, 'lscs-tech-talk-2026', null),
  (3, 3, 'Harlequin Fall Showcase', 'Teresa Yuchengco Auditorium', 'HarlequinShowcase',
     '2026-11-21 18:00:00+08', '2026-11-21 21:00:00+08', 200, 'harlequin-fall-showcase', null),
  (4, 1, 'Freshmen Welcome Night', 'Br. Andrew Gonzalez Hall', 'WelcomeNight',
     '2026-11-28 17:00:00+08', '2026-11-28 22:00:00+08', 250, 'freshmen-welcome-night', null),
  (5, 2, 'LSCS Hackathon 2026', 'Andrew Hall, 18th Floor', 'LSCSHack26',
     '2026-10-10 09:00:00+08', '2026-10-11 18:00:00+08', 400, 'lscs-hackathon-2026', '2026-10-20 10:00:00+08')
) v(n, organizer, name, location, hashtag, start_at, end_at, photo_capacity, share_slug, archived_at)
on conflict (id) do update set
  organizer_id = excluded.organizer_id,
  name = excluded.name,
  location = excluded.location,
  hashtag = excluded.hashtag,
  start_at = excluded.start_at,
  end_at = excluded.end_at,
  status = excluded.status,
  photo_capacity = excluded.photo_capacity,
  share_slug = excluded.share_slug,
  share_link_active = excluded.share_link_active,
  archived_at = excluded.archived_at;

-- Participants (guests, so no Auth account) -----------------------------------

insert into public.participants (id, event_id, name, email, joined_at)
select pg_temp.sid(3, n), pg_temp.sid(2, event), name, email, joined_at
from (values
  -- Animo Christmas Party
  (1, 1, 'Carlo Mendoza',     'carlo.mendoza@yahoo.com',     now() - interval '2 hours 50 minutes'),
  (2, 1, 'Jasmine Tan',       'jasmine.tan@test.com',        now() - interval '2 hours 45 minutes'),
  (3, 1, 'Paolo Cruz',        'paolo.cruz@test.com',         now() - interval '2 hours 40 minutes'),
  (4, 1, 'Kristine Bautista', 'kristine.bautista@gmail.com', now() - interval '2 hours 30 minutes'),
  (5, 1, 'Joshua Ramos',      'joshua.ramos@dlsu.edu.ph',    now() - interval '2 hours 20 minutes'),
  (6, 1, 'Angelica Navarro',  'angelica.navarro@yahoo.com',  now() - interval '2 hours'),
  (7, 1, 'Enzo Garcia',       'enzo.garcia@gmail.com',       now() - interval '1 hour 40 minutes'),
  -- Harlequin Fall Showcase
  (8,  3, 'Bea Aquino',      'bea.aquino@dlsu.edu.ph',   '2026-11-21 18:05:00+08'::timestamptz),
  (9,  3, 'Trisha Lopez',    'trisha.lopez@gmail.com',   '2026-11-21 18:10:00+08'),
  (10, 3, 'Gabriel Torres',  'gabriel.torres@yahoo.com', '2026-11-21 18:12:00+08'),
  (11, 3, 'Jasmine Tan',     'jasmine.tan@test.com',     '2026-11-21 18:20:00+08'),
  (12, 3, 'Nicole Castillo', 'nicole.castillo@gmail.com','2026-11-21 18:30:00+08'),
  (13, 3, 'Miko Pascual',    'miko.pascual@dlsu.edu.ph', '2026-11-21 18:45:00+08'),
  -- Freshmen Welcome Night
  (14, 4, 'Kristine Bautista', 'kristine.bautista@gmail.com', '2026-11-28 17:05:00+08'),
  (15, 4, 'Danica Soriano',    'danica.soriano@gmail.com',    '2026-11-28 17:10:00+08'),
  (16, 4, 'Luis Fernandez',    'luis.fernandez@dlsu.edu.ph',  '2026-11-28 17:15:00+08'),
  (17, 4, 'Sofia Manalo',      'sofia.manalo@yahoo.com',      '2026-11-28 17:30:00+08'),
  (18, 4, 'Ivan Ocampo',       'ivan.ocampo@gmail.com',       '2026-11-28 17:40:00+08'),
  (19, 4, 'Carlo Mendoza',     'carlo.mendoza@yahoo.com',     '2026-11-28 18:00:00+08'),
  (20, 4, 'Rica Salazar',      'rica.salazar@dlsu.edu.ph',    '2026-11-28 18:20:00+08'),
  -- LSCS Hackathon 2026
  (21, 5, 'Marco Dela Cruz', 'marco.delacruz@dlsu.edu.ph', '2026-10-10 09:10:00+08'),
  (22, 5, 'Jerome Valdez',   'jerome.valdez@gmail.com',    '2026-10-10 09:15:00+08'),
  (23, 5, 'Enzo Garcia',     'enzo.garcia@gmail.com',      '2026-10-10 09:20:00+08'),
  (24, 5, 'Luis Fernandez',  'luis.fernandez@dlsu.edu.ph', '2026-10-10 09:30:00+08'),
  (25, 5, 'Miko Pascual',    'miko.pascual@dlsu.edu.ph',   '2026-10-10 09:45:00+08'),
  (26, 5, 'Joshua Ramos',    'joshua.ramos@dlsu.edu.ph',   '2026-10-10 10:30:00+08')
) v(n, event, name, email, joined_at)
on conflict (id) do update set
  event_id = excluded.event_id,
  name = excluded.name,
  email = excluded.email,
  joined_at = excluded.joined_at;

-- Photos ----------------------------------------------------------------------
-- storage_path starts as a placeholder path. `npm run seed` (or seed:photos)
-- uploads the files and fills in storage_path, mime_type and size, and
-- re-running this file keeps whatever it set.

insert into public.photos (
  id, event_id, participant_id, is_anonymous, storage_path, mime_type, status, uploaded_at
)
select pg_temp.sid(4, n), pg_temp.sid(2, event), pg_temp.sid(3, participant), is_anonymous,
  format('events/%s/seed-%s.png', pg_temp.sid(2, event), file), 'image/png',
  status::public.photo_status, uploaded_at
from (values
  -- Animo Christmas Party
  (1,  1, 3,  false, 'christmas_tree_lighting', 'visible', now() - interval '2 hours 30 minutes'),  -- Photo A
  (2,  1, 2,  true,  'parol_making_booth',      'visible', now() - interval '2 hours 20 minutes'),  -- Photo B
  (3,  1, 4,  false, 'barkada_group_selfie',    'visible', now() - interval '2 hours 10 minutes'),  -- Photo C
  (4,  1, 5,  false, 'food_stall_line',         'hidden',  now() - interval '1 hour 50 minutes'),   -- Photo D
  (5,  1, 6,  false, 'choir_performance',       'visible', now() - interval '1 hour 30 minutes'),   -- Photo E
  (6,  1, 1,  true,  'exchange_gift_reveal',    'visible', now() - interval '1 hour'),              -- Photo F
  -- Harlequin Fall Showcase
  (7,  3, 8,  false, 'opening_number',          'visible', '2026-11-21 18:40:00+08'::timestamptz),  -- Photo G
  (8,  3, 9,  true,  'backstage_makeup',        'visible', '2026-11-21 19:05:00+08'),               -- Photo H
  (9,  3, 10, false, 'second_act_blurry',       'visible', '2026-11-21 19:30:00+08'),               -- Photo I
  (10, 3, 12, false, 'curtain_call',            'visible', '2026-11-21 20:15:00+08'),               -- Photo J
  -- Freshmen Welcome Night
  (11, 4, 15, false, 'welcome_banner',          'visible', '2026-11-28 17:50:00+08'),               -- Photo K
  (12, 4, 16, false, 'rude_gesture_photo',      'removed', '2026-11-28 18:30:00+08'),               -- Photo L
  (13, 4, 17, true,  'org_fair_booths',         'visible', '2026-11-28 19:10:00+08'),               -- Photo M
  (14, 4, 18, false, 'freshie_icebreaker',      'visible', '2026-11-28 20:00:00+08'),               -- Photo N
  (15, 4, 20, false, 'closing_fireworks_dark',  'hidden',  '2026-11-28 21:15:00+08'),               -- Photo O
  -- LSCS Hackathon 2026
  (16, 5, 21, false, 'opening_ceremony',        'visible', '2026-10-10 11:00:00+08'),               -- Photo P
  (17, 5, 22, false, 'team_whiteboard',         'visible', '2026-10-10 15:30:00+08'),               -- Photo Q
  (18, 5, 23, true,  'late_night_coding',       'visible', '2026-10-11 02:15:00+08'),               -- Photo R
  (19, 5, 24, false, 'awarding_ceremony',       'visible', '2026-10-11 16:45:00+08')                -- Photo S
) v(n, event, participant, is_anonymous, file, status, uploaded_at)
on conflict (id) do update set
  event_id = excluded.event_id,
  participant_id = excluded.participant_id,
  is_anonymous = excluded.is_anonymous,
  status = excluded.status,
  uploaded_at = excluded.uploaded_at;

-- Likes (like_count is kept in sync by a trigger) ------------------------------

insert into public.photo_likes (photo_id, participant_id, event_id, created_at)
select ph.id, p.id, ph.event_id, greatest(ph.uploaded_at, p.joined_at) + interval '10 minutes'
from (values
  (1, 4), (1, 7), (1, 6),            -- A
  (2, 1), (2, 7),                    -- B
  (3, 3), (3, 2), (3, 5), (3, 6),    -- C
  (5, 4), (5, 1),                    -- E
  (6, 2), (6, 5),                    -- F
  (7, 9), (7, 11), (7, 13),          -- G
  (8, 8), (8, 12),                   -- H
  (9, 13),                           -- I
  (10, 8), (10, 10), (10, 9),        -- J
  (11, 14), (11, 16), (11, 19),      -- K
  (13, 15), (13, 20),                -- M
  (14, 17), (14, 14),                -- N
  (16, 22), (16, 23), (16, 26),      -- P
  (17, 21), (17, 24),                -- Q
  (18, 25),                          -- R
  (19, 21), (19, 22), (19, 25)       -- S
) v(photo, participant)
join public.photos ph on ph.id = pg_temp.sid(4, v.photo)
join public.participants p on p.id = pg_temp.sid(3, v.participant)
on conflict (photo_id, participant_id) do nothing;

-- Reports ---------------------------------------------------------------------
-- resolved = photo removed, dismissed = photo kept.

insert into public.reports (id, photo_id, event_id, status, reviewed_by, reviewed_at, resolution_note, created_at)
select pg_temp.sid(5, n), pg_temp.sid(4, photo), pg_temp.sid(2, event), status::public.report_status,
  pg_temp.sid(1, reviewer), reviewed_at, note, created_at
from (values
  (1, 1,  1, 'pending',   null::int, null::timestamptz, null,
     now() - interval '2 hours'),                                                          -- A
  (2, 2,  1, 'dismissed', 1, now() - interval '20 minutes', 'Kept: photo is fine',
     now() - interval '1 hour'),                                                           -- B
  (3, 12, 4, 'resolved',  4, '2026-11-29 09:15:00+08', 'Removed: offensive gesture aimed at another org',
     '2026-11-28 18:45:00+08'),                                                            -- C (Photo L)
  (4, 9,  3, 'dismissed', 3, '2026-11-22 10:00:00+08', 'Kept: taken during the show, no violation',
     '2026-11-21 20:00:00+08')                                                             -- D (Photo I)
) v(n, photo, event, status, reviewer, reviewed_at, note, created_at)
on conflict (id) do update set
  photo_id = excluded.photo_id,
  event_id = excluded.event_id,
  status = excluded.status,
  reviewed_by = excluded.reviewed_by,
  reviewed_at = excluded.reviewed_at,
  resolution_note = excluded.resolution_note,
  created_at = excluded.created_at;

insert into public.report_entries (id, report_id, participant_id, event_id, reason, description, created_at)
select pg_temp.sid(6, n), pg_temp.sid(5, report), pg_temp.sid(3, participant), pg_temp.sid(2, event),
  reason::public.report_reason, description, created_at
from (values
  (1, 1, 1,  1, 'inappropriate',  null, now() - interval '2 hours'),                -- A: Carlo
  (2, 1, 2,  1, 'privacy',        null, now() - interval '1 hour 40 minutes'),      -- A: Jasmine
  (3, 2, 3,  1, 'spam',           null, now() - interval '1 hour'),                 -- B: Paolo
  (4, 3, 15, 4, 'offensive',      null, '2026-11-28 18:45:00+08'::timestamptz),     -- C: Danica
  (5, 3, 18, 4, 'inappropriate',  null, '2026-11-28 19:00:00+08'),                  -- C: Ivan
  (6, 3, 14, 4, 'offensive',      null, '2026-11-28 19:20:00+08'),                  -- C: Kristine
  (7, 4, 8,  3, 'other', 'Photo is too blurry and blocks the view of the stage',
     '2026-11-21 20:00:00+08'),                                                     -- D: Bea
  (8, 4, 12, 3, 'not_from_event', null, '2026-11-21 20:30:00+08')                   -- D: Nicole
) v(n, report, participant, event, reason, description, created_at)
on conflict (id) do update set
  report_id = excluded.report_id,
  participant_id = excluded.participant_id,
  event_id = excluded.event_id,
  reason = excluded.reason,
  description = excluded.description,
  created_at = excluded.created_at;

commit;
