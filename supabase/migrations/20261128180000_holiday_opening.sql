-- Opening holiday balances and days worked per week.
-- Safe to run more than once. Existing staff row security still applies.
-- The employee portal does not return these columns.

begin;

alter table public.staff
  add column if not exists holiday_opening_days numeric not null default 0;

alter table public.staff
  add column if not exists holiday_opening_date date;

alter table public.staff
  add column if not exists holiday_days_per_week numeric not null default 5;

commit;
