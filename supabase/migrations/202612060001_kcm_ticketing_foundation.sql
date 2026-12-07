-- KCM Multi-Event Ticketing Foundation Migration
-- Version: 202612060001
-- Target: PostgreSQL 15+ / Supabase (auth.users, auth.uid(), service_role)

create extension if not exists pgcrypto;

-- 1. Organizers (multi-tenant organizer root)
create table if not exists public.organizers (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9\-]{1,48}[a-z0-9]$'),
  name text not null check (char_length(btrim(name)) between 2 and 100),
  contact_email text not null check (
    char_length(contact_email) between 5 and 120
    and contact_email ~* '^[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}$'
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Organizer Members (scoped RBAC per organizer/event, not global admin)
create table if not exists public.organizer_members (
  organizer_id uuid not null references public.organizers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'staff')),
  created_at timestamptz not null default now(),
  primary key (organizer_id, user_id)
);

-- 3. Events (reusable multi-event container)
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.organizers(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9\-]{1,62}[a-z0-9]$'),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null default 'Africa/Lusaka' check (char_length(btrim(timezone)) between 2 and 64),
  location text not null check (char_length(btrim(location)) between 2 and 200),
  capacity integer not null check (capacity > 0),
  currency char(3) not null default 'ZMW' check (currency ~ '^[A-Z]{3}$'),
  code_prefix text not null default 'TKT' check (code_prefix ~ '^[A-Z0-9]{2,8}$'),
  status text not null default 'draft' check (status in ('draft', 'published', 'closed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

-- 4. Event-Specific Ticket Types (authoritative server-side pricing)
create table if not exists public.ticket_types (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text not null default '' check (char_length(description) <= 400),
  price integer not null check (price >= 0),
  capacity integer check (capacity is null or capacity > 0),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, name),
  unique (id, event_id)
);

-- 5. Tickets (guest registration, payment tracking, atomic check-in)
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete restrict,
  ticket_type_id uuid not null,
  ticket_code text not null unique check (ticket_code ~ '^[A-Z0-9]{2,8}-[A-F0-9]{8}$'),
  guest_name text not null check (char_length(btrim(guest_name)) between 2 and 80),
  guest_email text not null check (
    guest_email = lower(btrim(guest_email))
    and char_length(guest_email) between 5 and 120
    and guest_email ~* '^[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}$'
  ),
  category text not null check (char_length(btrim(category)) between 1 and 60),
  price integer not null check (price >= 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'paid', 'refunded', 'void')),
  payment_provider text check (payment_provider is null or char_length(payment_provider) <= 40),
  payment_reference text check (payment_reference is null or char_length(payment_reference) <= 120),
  paid_at timestamptz,
  checked_in boolean not null default false,
  checked_in_at timestamptz,
  checked_in_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tickets_event_type_fk foreign key (ticket_type_id, event_id)
    references public.ticket_types(id, event_id) on delete restrict,
  constraint tickets_checkin_consistency check (
    (checked_in = false and checked_in_at is null)
    or (checked_in = true and checked_in_at is not null)
  ),
  constraint tickets_paid_consistency check (
    (payment_status = 'paid' and paid_at is not null)
    or (payment_status <> 'paid')
  )
);

-- 6. Payment Transactions (reconciliation ledger; never stores card PAN/CVC)
create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete restrict,
  event_id uuid not null references public.events(id) on delete restrict,
  provider text not null check (char_length(btrim(provider)) between 2 and 40),
  provider_event_id text not null unique check (char_length(btrim(provider_event_id)) between 2 and 120),
  provider_reference text not null check (char_length(btrim(provider_reference)) between 2 and 120),
  amount integer not null check (amount >= 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  status text not null check (status in ('initiated', 'succeeded', 'failed', 'refunded')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 7. Minimal Audit Trail (immutable administrative & webhook events)
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.organizers(id) on delete cascade,
  event_id uuid references public.events(id) on delete set null,
  ticket_id uuid references public.tickets(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_type text not null check (actor_type in ('admin', 'webhook', 'system')),
  action text not null check (char_length(btrim(action)) between 2 and 64),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Indexes for event ticket lists, payment reconciliation, ticket-code lookup, and audit trails
create index if not exists idx_organizer_members_user on public.organizer_members (user_id, organizer_id);
create index if not exists idx_events_organizer_status on public.events (organizer_id, status, starts_at);
create index if not exists idx_ticket_types_event_active on public.ticket_types (event_id, is_active, sort_order);
create index if not exists idx_tickets_event_created on public.tickets (event_id, created_at desc);
create index if not exists idx_tickets_payment_reconciliation on public.tickets (event_id, payment_status, created_at desc);
create unique index if not exists idx_tickets_provider_ref on public.tickets (payment_provider, payment_reference)
  where payment_reference is not null;
create index if not exists idx_tickets_guest_email on public.tickets (event_id, guest_email);
create index if not exists idx_payment_tx_ticket on public.payment_transactions (ticket_id, created_at desc);
create index if not exists idx_audit_logs_event on public.audit_logs (event_id, created_at desc);

-- Updated-at trigger helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_catalog
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_organizers_updated_at on public.organizers;
create trigger trg_organizers_updated_at before update on public.organizers
  for each row execute function public.set_updated_at();

drop trigger if exists trg_events_updated_at on public.events;
create trigger trg_events_updated_at before update on public.events
  for each row execute function public.set_updated_at();

drop trigger if exists trg_ticket_types_updated_at on public.ticket_types;
create trigger trg_ticket_types_updated_at before update on public.ticket_types
  for each row execute function public.set_updated_at();

drop trigger if exists trg_tickets_updated_at on public.tickets;
create trigger trg_tickets_updated_at before update on public.tickets
  for each row execute function public.set_updated_at();

-- Enable Row Level Security on all tables
alter table public.organizers enable row level security;
alter table public.organizer_members enable row level security;
alter table public.events enable row level security;
alter table public.ticket_types enable row level security;
alter table public.tickets enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.audit_logs enable row level security;

-- Scoped membership helpers
create or replace function public.is_organizer_member(
  p_organizer_id uuid,
  p_allowed_roles text[] default array['owner', 'admin', 'staff']
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select exists (
    select 1
    from public.organizer_members om
    where om.organizer_id = p_organizer_id
      and om.user_id = auth.uid()
      and om.role = any(p_allowed_roles)
  );
$$;

create or replace function public.is_event_admin(
  p_event_id uuid,
  p_allowed_roles text[] default array['owner', 'admin', 'staff']
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select exists (
    select 1
    from public.events e
    join public.organizer_members om on om.organizer_id = e.organizer_id
    where e.id = p_event_id
      and om.user_id = auth.uid()
      and om.role = any(p_allowed_roles)
  );
$$;

revoke all on function public.is_organizer_member(uuid, text[]) from public;
grant execute on function public.is_organizer_member(uuid, text[]) to authenticated;

revoke all on function public.is_event_admin(uuid, text[]) from public;
grant execute on function public.is_event_admin(uuid, text[]) to authenticated;

-- RLS Policies
-- Organizers: members read own organizer; owners update
create policy "Members read their organizers" on public.organizers
  for select to authenticated
  using (public.is_organizer_member(id));

create policy "Owners update their organizers" on public.organizers
  for update to authenticated
  using (public.is_organizer_member(id, array['owner']))
  with check (public.is_organizer_member(id, array['owner']));

-- Organizer Members: read own or same organizer if owner/admin; only owner manages
create policy "Members read organizer roster" on public.organizer_members
  for select to authenticated
  using (user_id = auth.uid() or public.is_organizer_member(organizer_id, array['owner', 'admin']));

create policy "Owners manage organizer members" on public.organizer_members
  for all to authenticated
  using (public.is_organizer_member(organizer_id, array['owner']))
  with check (public.is_organizer_member(organizer_id, array['owner']));

-- Events: public sees published events; organizer members see all their events
create policy "Public reads published events" on public.events
  for select to anon, authenticated
  using (status = 'published' or public.is_organizer_member(organizer_id));

create policy "Organizer admins manage events" on public.events
  for insert to authenticated
  with check (public.is_organizer_member(organizer_id, array['owner', 'admin']));

create policy "Organizer admins update events" on public.events
  for update to authenticated
  using (public.is_organizer_member(organizer_id, array['owner', 'admin']))
  with check (public.is_organizer_member(organizer_id, array['owner', 'admin']));

-- Ticket Types: public sees active types for published events; organizer admins manage
create policy "Public reads active ticket types" on public.ticket_types
  for select to anon, authenticated
  using (
    (is_active = true and exists (
      select 1 from public.events e where e.id = event_id and e.status = 'published'
    ))
    or public.is_event_admin(event_id)
  );

create policy "Organizer admins manage ticket types" on public.ticket_types
  for all to authenticated
  using (public.is_event_admin(event_id, array['owner', 'admin']))
  with check (public.is_event_admin(event_id, array['owner', 'admin']));

-- Tickets: NO direct anon read/insert/update; organizer staff/admins scoped to event
create policy "Event staff read event tickets" on public.tickets
  for select to authenticated
  using (public.is_event_admin(event_id));

-- Payment transactions & audit logs: read-only for scoped event admins
create policy "Event admins read payment transactions" on public.payment_transactions
  for select to authenticated
  using (public.is_event_admin(event_id, array['owner', 'admin']));

create policy "Event admins read audit logs" on public.audit_logs
  for select to authenticated
  using (public.is_event_admin(event_id, array['owner', 'admin']) or public.is_organizer_member(organizer_id, array['owner', 'admin']));

-- Secure Registration RPC (fixes v_category, null checks, email validation, price integrity, capacity guard)
create or replace function public.register_event_ticket(
  p_event_slug text,
  p_name text,
  p_email text,
  p_ticket_type_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_event record;
  v_ticket_type record;
  v_name text;
  v_email text;
  v_category text;
  v_slug text;
  v_code text;
  v_total_count integer;
  v_type_count integer;
  v_attempts integer := 0;
begin
  v_slug := lower(btrim(coalesce(p_event_slug, '')));
  v_name := btrim(coalesce(p_name, ''));
  v_email := lower(btrim(coalesce(p_email, '')));
  v_category := btrim(coalesce(p_ticket_type_name, ''));

  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Please enter a name between 2 and 80 characters';
  end if;

  if char_length(v_email) < 5 or char_length(v_email) > 120
     or v_email !~* '^[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}$' then
    raise exception 'Please enter a valid email address';
  end if;

  if v_category = '' then
    raise exception 'Please select a valid ticket category';
  end if;

  -- Lock event row to enforce event capacity safely under concurrency
  select id, organizer_id, slug, name, currency, capacity, status, code_prefix
  into v_event
  from public.events
  where slug = v_slug
  for update;

  if not found then
    raise exception 'Event not found';
  end if;

  if v_event.status <> 'published' then
    raise exception 'Registration is currently closed for this event';
  end if;

  select id, name, price, capacity, is_active
  into v_ticket_type
  from public.ticket_types
  where event_id = v_event.id
    and lower(name) = lower(v_category)
    and is_active = true
  for update;

  if not found then
    raise exception 'Invalid or inactive ticket category';
  end if;

  select count(*) into v_total_count
  from public.tickets
  where event_id = v_event.id
    and payment_status <> 'void';

  if v_total_count >= v_event.capacity then
    raise exception 'This event has reached full capacity';
  end if;

  if v_ticket_type.capacity is not null then
    select count(*) into v_type_count
    from public.tickets
    where ticket_type_id = v_ticket_type.id
      and payment_status <> 'void';

    if v_type_count >= v_ticket_type.capacity then
      raise exception 'Selected ticket category is sold out';
    end if;
  end if;

  -- Generate unique ticket code using authoritative server prefix
  loop
    v_attempts := v_attempts + 1;
    v_code := v_event.code_prefix || '-' || upper(encode(gen_random_bytes(4), 'hex'));
    begin
      insert into public.tickets (
        event_id,
        ticket_type_id,
        ticket_code,
        guest_name,
        guest_email,
        category,
        price,
        currency,
        payment_status,
        checked_in
      )
      values (
        v_event.id,
        v_ticket_type.id,
        v_code,
        v_name,
        v_email,
        v_ticket_type.name,
        v_ticket_type.price,
        v_event.currency,
        'pending',
        false
      );
      exit;
    exception when unique_violation then
      if v_attempts >= 5 then
        raise exception 'Could not allocate unique ticket code, please retry';
      end if;
    end;
  end loop;

  return jsonb_build_object(
    'ticket_code', v_code,
    'event_slug', v_event.slug,
    'event_name', v_event.name,
    'guest_name', v_name,
    'category', v_ticket_type.name,
    'price', v_ticket_type.price,
    'currency', v_event.currency,
    'payment_status', 'pending'
  );
end;
$$;

-- Backward-compatible KCM wrapper preserving original signature safely
create or replace function public.register_kcm_ticket(p_name text, p_email text, p_category text)
returns jsonb
language sql
security definer
set search_path = public, pg_catalog
as $$
  select public.register_event_ticket('kcm', p_name, p_email, p_category);
$$;

-- Trusted Server-Only Payment Settlement RPC (never exposed to anon/authenticated clients)
create or replace function public.confirm_ticket_payment(
  p_ticket_code text,
  p_provider text,
  p_provider_event_id text,
  p_provider_reference text,
  p_paid_amount integer,
  p_paid_currency char(3)
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_ticket record;
  v_organizer_id uuid;
begin
  select t.*, e.organizer_id
  into v_ticket
  from public.tickets t
  join public.events e on e.id = t.event_id
  where t.ticket_code = upper(btrim(coalesce(p_ticket_code, '')))
  for update;

  if not found then
    raise exception 'Ticket not found';
  end if;

  v_organizer_id := v_ticket.organizer_id;

  if p_paid_amount <> v_ticket.price or upper(p_paid_currency) <> v_ticket.currency then
    raise exception 'Payment amount or currency mismatch';
  end if;

  -- Idempotent on duplicate provider_event_id
  insert into public.payment_transactions (
    ticket_id, event_id, provider, provider_event_id, provider_reference, amount, currency, status
  ) values (
    v_ticket.id, v_ticket.event_id, btrim(p_provider), btrim(p_provider_event_id),
    btrim(p_provider_reference), p_paid_amount, upper(p_paid_currency), 'succeeded'
  )
  on conflict (provider_event_id) do nothing;

  if not found then
    return jsonb_build_object('ticket_code', v_ticket.ticket_code, 'payment_status', v_ticket.payment_status, 'idempotent', true);
  end if;

  update public.tickets
  set payment_status = 'paid',
      payment_provider = btrim(p_provider),
      payment_reference = btrim(p_provider_reference),
      paid_at = coalesce(paid_at, now())
  where id = v_ticket.id
    and payment_status = 'pending';

  insert into public.audit_logs (organizer_id, event_id, ticket_id, actor_type, action, details)
  values (
    v_organizer_id,
    v_ticket.event_id,
    v_ticket.id,
    'webhook',
    'payment_confirmed',
    jsonb_build_object('provider', p_provider, 'reference', p_provider_reference, 'amount', p_paid_amount, 'currency', upper(p_paid_currency))
  );

  return jsonb_build_object('ticket_code', v_ticket.ticket_code, 'payment_status', 'paid', 'idempotent', false);
end;
$$;

-- Atomic Door Check-In RPC (prevents concurrent double check-in)
create or replace function public.check_in_ticket(
  p_ticket_code text,
  p_event_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_code text;
  v_ticket record;
  v_updated record;
  v_organizer_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  v_code := upper(btrim(coalesce(p_ticket_code, '')));
  if v_code = '' then
    raise exception 'Ticket code is required';
  end if;

  select t.*, e.organizer_id
  into v_ticket
  from public.tickets t
  join public.events e on e.id = t.event_id
  where t.ticket_code = v_code
    and (p_event_id is null or t.event_id = p_event_id);

  if not found then
    raise exception 'Ticket not found';
  end if;

  if not public.is_event_admin(v_ticket.event_id) then
    raise exception 'Not authorized for this event';
  end if;

  if v_ticket.payment_status <> 'paid' then
    raise exception 'Ticket payment is % — payment confirmation required before check-in', v_ticket.payment_status;
  end if;

  update public.tickets
  set checked_in = true,
      checked_in_at = now(),
      checked_in_by = auth.uid()
  where id = v_ticket.id
    and checked_in = false
    and payment_status = 'paid'
  returning id, ticket_code, guest_name, category, checked_in_at into v_updated;

  if not found then
    raise exception 'Ticket % has already been checked in', v_ticket.ticket_code;
  end if;

  v_organizer_id := v_ticket.organizer_id;
  insert into public.audit_logs (organizer_id, event_id, ticket_id, actor_user_id, actor_type, action, details)
  values (
    v_organizer_id,
    v_ticket.event_id,
    v_updated.id,
    auth.uid(),
    'admin',
    'ticket_checked_in',
    jsonb_build_object('ticket_code', v_updated.ticket_code)
  );

  return jsonb_build_object(
    'ticket_code', v_updated.ticket_code,
    'guest_name', v_updated.guest_name,
    'category', v_updated.category,
    'checked_in', true,
    'checked_in_at', v_updated.checked_in_at
  );
end;
$$;

-- Least-privilege execution & table grants
revoke all on function public.register_event_ticket(text, text, text, text) from public;
grant execute on function public.register_event_ticket(text, text, text, text) to anon, authenticated;

revoke all on function public.register_kcm_ticket(text, text, text) from public;
grant execute on function public.register_kcm_ticket(text, text, text) to anon, authenticated;

revoke all on function public.confirm_ticket_payment(text, text, text, text, integer, char) from public, anon, authenticated;
grant execute on function public.confirm_ticket_payment(text, text, text, text, integer, char) to service_role;

revoke all on function public.check_in_ticket(text, uuid) from public, anon;
grant execute on function public.check_in_ticket(text, uuid) to authenticated;

revoke all on table public.tickets from anon, public;
grant select on table public.tickets to authenticated;
grant select on table public.events to anon, authenticated;
grant select on table public.ticket_types to anon, authenticated;
grant select, update on table public.organizers to authenticated;
grant select, insert, update, delete on table public.organizer_members to authenticated;
grant select on table public.payment_transactions to authenticated;
grant select on table public.audit_logs to authenticated;
