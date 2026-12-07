-- Seed initial KCM organizer, event, and ticket types (Girls 150 ZMW, Boys 200 ZMW)
-- Safe & idempotent: contains no fake guests, credentials, or personal data.

insert into public.organizers (slug, name, contact_email)
values ('kcm-events', 'KCM Events', 'tickets@kcm-events.example.org')
on conflict (slug) do nothing;

with org as (
  select id from public.organizers where slug = 'kcm-events'
),
ev as (
  insert into public.events (
    organizer_id,
    slug,
    name,
    description,
    starts_at,
    ends_at,
    timezone,
    location,
    capacity,
    currency,
    code_prefix,
    status
  )
  select
    org.id,
    'kcm',
    'K.C.M — One Last Dance: 2026 Finale',
    '2026 Finale at Choeef & Booze, Cool Side Lodge. 18+ only. An additional ZMW 50 applies for payments made at the gate.',
    timestamptz '2026-12-27 14:00:00+02',
    timestamptz '2026-12-27 23:59:00+02',
    'Africa/Lusaka',
    'Choeef & Booze · Cool Side Lodge',
    500,
    'ZMW',
    'KCM',
    'published'
  from org
  on conflict (slug) do update
    set name = excluded.name,
        currency = excluded.currency,
        timezone = excluded.timezone,
        location = excluded.location
  returning id
)
insert into public.ticket_types (event_id, name, description, price, is_active, sort_order)
select ev.id, v.name, v.description, v.price, true, v.sort_order
from ev
cross join (
  values
    ('Girls', 'Advance Girls pass (18+ only, +ZMW 50 at the gate)', 150, 1),
    ('Boys', 'Advance Boys pass (18+ only, +ZMW 50 at the gate)', 200, 2)
) as v(name, description, price, sort_order)
on conflict (event_id, name) do nothing;
