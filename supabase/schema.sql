-- Boite Mail (Gestion Boite Mail) - Supabase schema
-- Run this in Supabase SQL Editor.

create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  phone text,
  password_hash text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  is_admin boolean not null default false,
  auth_provider text not null default 'local',
  created_at timestamptz not null default now(),
  approved_at timestamptz
);

-- Basic RLS (desktop app uses anon key; admin approval gates access inside the app)
alter table public.app_users enable row level security;

create policy "app_users_select_anon" on public.app_users
  for select to anon using (true);

create policy "app_users_insert_anon" on public.app_users
  for insert to anon with check (true);

create policy "app_users_update_anon" on public.app_users
  for update to anon using (true) with check (true);

create policy "app_users_delete_anon" on public.app_users
  for delete to anon using (true);

-- Optional: create an index on email
create index if not exists app_users_email_idx on public.app_users (lower(email));
