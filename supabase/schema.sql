-- PixelPlay - skema Supabase (jalankan di SQL Editor project Supabase Free)
-- Akun login dikelola Supabase Auth. Tabel profiles menyimpan data tambahan.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  nama text not null,
  role text not null default 'user' check (role in ('user', 'admin')),
  genre text not null default '',
  level text not null default '',
  platforms jsonb not null default '[]'::jsonb check (jsonb_typeof(platforms) = 'array'),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;

-- Cek apakah pengguna yang sedang login adalah admin.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin"
on public.profiles
for select
to authenticated
using (id = (select auth.uid()) or public.is_admin());

-- Akun pertama menjadi admin; akun berikutnya menjadi user.
-- Pendaftaran dari aplikasi lewat Supabase Auth, bukan insert langsung ke profiles.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  first_admin boolean;
  display_name text;
  platforms_json jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('public.profiles.role'));
  select not exists (
    select 1 from public.profiles where role = 'admin'
  ) into first_admin;

  display_name := btrim(coalesce(new.raw_user_meta_data ->> 'nama', ''));
  if char_length(display_name) < 2 then
    raise exception 'Nama panggilan minimal 2 karakter.';
  end if;

  platforms_json := coalesce(new.raw_user_meta_data -> 'platforms', '[]'::jsonb);
  if jsonb_typeof(platforms_json) <> 'array' then
    platforms_json := '[]'::jsonb;
  end if;

  insert into public.profiles (id, email, nama, role, genre, level, platforms)
  values (
    new.id,
    lower(coalesce(new.email, '')),
    display_name,
    case when first_admin then 'admin' else 'user' end,
    coalesce(new.raw_user_meta_data ->> 'genre', ''),
    coalesce(new.raw_user_meta_data ->> 'level', ''),
    platforms_json
  );
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Admin mengubah role lewat fungsi ini supaya role tidak bisa diubah langsung dari browser.
create or replace function public.admin_set_role(target_id uuid, new_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_role text;
  admin_count integer;
begin
  if new_role is null or new_role not in ('user', 'admin') then
    raise exception 'Role tidak valid.';
  end if;
  if not public.is_admin() then
    raise exception 'Hanya admin yang dapat mengubah role.';
  end if;

  perform pg_advisory_xact_lock(hashtext('public.profiles.role'));

  select role into target_role
  from public.profiles
  where id = target_id
  for update;

  if not found then
    raise exception 'Akun tidak ditemukan.';
  end if;
  if target_role = new_role then
    return;
  end if;
  if target_role = 'admin' then
    select count(*) into admin_count from public.profiles where role = 'admin';
    if admin_count <= 1 then
      raise exception 'Minimal harus ada satu admin.';
    end if;
  end if;

  update public.profiles set role = new_role where id = target_id;
end;
$$;

revoke all on function public.admin_set_role(uuid, text) from public;
grant execute on function public.admin_set_role(uuid, text) to authenticated;
