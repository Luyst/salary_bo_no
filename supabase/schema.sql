-- Run this once in Supabase Dashboard > SQL Editor.
-- The table is explicitly exposed to the Data API for current Supabase projects.

create table if not exists public.payroll_periods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

alter table public.payroll_periods enable row level security;

grant select, insert, update, delete on table public.payroll_periods to anon, authenticated;

create policy "Anyone can manage payroll periods without sign-in"
on public.payroll_periods for all to anon
using (true)
with check (true);

create policy "Users can read their own payroll periods"
on public.payroll_periods for select to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can create their own payroll periods"
on public.payroll_periods for insert to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their own payroll periods"
on public.payroll_periods for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users can delete their own payroll periods"
on public.payroll_periods for delete to authenticated
using ((select auth.uid()) = user_id);

create or replace function public.set_payroll_period_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists payroll_periods_set_updated_at on public.payroll_periods;
create trigger payroll_periods_set_updated_at
before update on public.payroll_periods
for each row execute function public.set_payroll_period_updated_at();
