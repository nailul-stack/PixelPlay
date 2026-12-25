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
    from public.profiles p join auth.users u on u.id = p.id
    where p.id = (select auth.uid())
      and p.role = 'admin'
      and lower(u.email) = 'nailulkhair2007@gmail.com'
      and lower(p.email) = lower(u.email)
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

-- Semua pendaftar baru menjadi user.
-- Pendaftaran dari aplikasi lewat Supabase Auth, bukan insert langsung ke profiles.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  display_name text;
  platforms_json jsonb;
begin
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
    'user',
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

-- Hapus jalur promosi lama tanpa mengubah data akun.
drop function if exists public.admin_set_role(uuid, text);
