create table if not exists public.user_profiles (
  user_id text primary key,
  email text not null default '',
  display_name text not null default '',
  bio text not null default '',
  avatar_url text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.user_favorites (
  user_id text not null,
  song_id text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, song_id)
);

create table if not exists public.user_playlists (
  user_id text not null,
  playlist_id text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, playlist_id)
);

create table if not exists public.user_history (
  user_id text not null,
  song_id text not null,
  payload jsonb not null,
  played_at timestamptz not null default now(),
  primary key (user_id, song_id)
);

alter table public.user_profiles enable row level security;
alter table public.user_favorites enable row level security;
alter table public.user_playlists enable row level security;
alter table public.user_history enable row level security;

drop policy if exists "Users manage their own profile" on public.user_profiles;
create policy "Users manage their own profile"
  on public.user_profiles for all to authenticated
  using (user_id = (select auth.jwt() ->> 'sub'))
  with check (user_id = (select auth.jwt() ->> 'sub'));

drop policy if exists "Users manage their own favorites" on public.user_favorites;
create policy "Users manage their own favorites"
  on public.user_favorites for all to authenticated
  using (user_id = (select auth.jwt() ->> 'sub'))
  with check (user_id = (select auth.jwt() ->> 'sub'));

drop policy if exists "Users manage their own playlists" on public.user_playlists;
create policy "Users manage their own playlists"
  on public.user_playlists for all to authenticated
  using (user_id = (select auth.jwt() ->> 'sub'))
  with check (user_id = (select auth.jwt() ->> 'sub'));

drop policy if exists "Users manage their own history" on public.user_history;
create policy "Users manage their own history"
  on public.user_history for all to authenticated
  using (user_id = (select auth.jwt() ->> 'sub'))
  with check (user_id = (select auth.jwt() ->> 'sub'));

grant select, insert, update, delete on public.user_profiles to authenticated;
grant select, insert, update, delete on public.user_favorites to authenticated;
grant select, insert, update, delete on public.user_playlists to authenticated;
grant select, insert, update, delete on public.user_history to authenticated;
