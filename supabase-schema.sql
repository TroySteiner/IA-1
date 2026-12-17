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

create index if not exists responses_quiz_created_idx
  on public.responses (quiz_id, created_at desc);

alter table public.quizzes enable row level security;
alter table public.responses enable row level security;

grant select on public.quizzes to anon, authenticated;
grant insert, update, delete on public.quizzes to authenticated;
grant insert on public.responses to anon, authenticated;
grant select on public.responses to authenticated;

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
