create extension if not exists pgcrypto;

create table if not exists public.quizzes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  description text not null default '',
  definition jsonb not null,
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.responses (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes (id) on delete cascade,
  participant_id uuid references auth.users (id) on delete set null,
  answers jsonb not null,
  scores jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.responses
  add column if not exists participant_id uuid references auth.users (id) on delete set null;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists display_name text not null default '',
  add column if not exists updated_at timestamptz not null default now();

insert into public.profiles (id, display_name)
select id, coalesce(raw_user_meta_data->>'display_name', '')
from auth.users
on conflict (id) do update
set display_name = excluded.display_name,
    updated_at = now();

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', ''))
  on conflict (id) do update
  set display_name = excluded.display_name,
      updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update of raw_user_meta_data on auth.users
  for each row execute function public.handle_new_auth_user();

create index if not exists responses_quiz_created_idx
  on public.responses (quiz_id, created_at desc);

alter table public.quizzes enable row level security;
alter table public.responses enable row level security;
alter table public.profiles enable row level security;

grant select on public.quizzes to anon, authenticated;
grant insert, update, delete on public.quizzes to authenticated;
grant insert on public.responses to anon, authenticated;
grant select on public.responses to authenticated;
grant select, insert, update on public.profiles to authenticated;

drop policy if exists "Owners manage their quizzes" on public.quizzes;
create policy "Owners manage their quizzes"
  on public.quizzes for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "Anyone can read published quizzes" on public.quizzes;
create policy "Anyone can read published quizzes"
  on public.quizzes for select to anon, authenticated
  using (is_published = true);

drop policy if exists "Participants submit responses to published quizzes" on public.responses;
create policy "Participants submit responses to published quizzes"
  on public.responses for insert to anon, authenticated
  with check (
    (participant_id is null or participant_id = (select auth.uid()))
    and
    exists (
      select 1
      from public.quizzes
      where quizzes.id = responses.quiz_id
        and quizzes.is_published = true
    )
  );

drop policy if exists "Quiz owners read their responses" on public.responses;
create policy "Quiz owners read their responses"
  on public.responses for select to authenticated
  using (
    exists (
      select 1
      from public.quizzes
      where quizzes.id = responses.quiz_id
        and quizzes.owner_id = (select auth.uid())
    )
  );

drop policy if exists "Participants read their own responses" on public.responses;
create policy "Participants read their own responses"
  on public.responses for select to authenticated
  using (participant_id = (select auth.uid()));

drop policy if exists "Users manage their own profile" on public.profiles;
create policy "Users manage their own profile"
  on public.profiles for all to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "Quiz owners read participant profiles" on public.profiles;
create policy "Quiz owners read participant profiles"
  on public.profiles for select to authenticated
  using (
    exists (
      select 1
      from public.responses
      join public.quizzes on quizzes.id = responses.quiz_id
      where responses.participant_id = profiles.id
        and quizzes.owner_id = (select auth.uid())
    )
  );
