-- Spades Royal Live — Supabase Schema
-- Paste this into your Supabase project's SQL Editor and click "Run".

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  avatar text not null default 'spade-gold',
  pin_hash text,
  created_at timestamptz not null default now()
);

create unique index if not exists profiles_name_lower_idx
  on public.profiles (lower(name));

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  session_id uuid not null references public.sessions(id) on delete cascade,
  host_profile_id uuid not null,
  mode text not null default 'partners' check (mode in ('partners', 'cutthroat')),
  rules jsonb not null,
  status text not null default 'lobby' check (status in ('lobby', 'bidding', 'playing', 'tricks', 'finished')),
  dealer_seat smallint not null default 0,
  current_round integer not null default 1,
  seats jsonb not null default '[null, null, null, null]'::jsonb,
  current_bids jsonb not null default '{}'::jsonb,
  current_tricks jsonb not null default '{}'::jsonb,
  rounds jsonb not null default '[]'::jsonb,
  team_names jsonb not null default '{"A":"Gold Team (N/S)","B":"Ivory Team (E/W)"}'::jsonb,
  winner jsonb,
  rematch_room_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists rooms_code_idx on public.rooms (code);
create index if not exists rooms_session_idx on public.rooms (session_id);
create index if not exists rooms_status_idx on public.rooms (status);

-- Open casual game-night RLS policies (profiles are protected in-app by optional 4-digit PINs)
alter table public.profiles enable row level security;
alter table public.sessions enable row level security;
alter table public.rooms enable row level security;

drop policy if exists "Allow public read/write profiles" on public.profiles;
create policy "Allow public read/write profiles"
  on public.profiles for all using (true) with check (true);

drop policy if exists "Allow public read/write sessions" on public.sessions;
create policy "Allow public read/write sessions"
  on public.sessions for all using (true) with check (true);

drop policy if exists "Allow public read/write rooms" on public.rooms;
create policy "Allow public read/write rooms"
  on public.rooms for all using (true) with check (true);

-- Grant table access to Supabase API roles (required on newer Supabase projects)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.profiles to anon, authenticated;
grant select, insert, update, delete on table public.sessions to anon, authenticated;
grant select, insert, update, delete on table public.rooms to anon, authenticated;

-- Enable live Postgres Realtime broadcasts for tables
alter publication supabase_realtime add table public.rooms;
alter publication supabase_realtime add table public.sessions;
alter publication supabase_realtime add table public.profiles;
