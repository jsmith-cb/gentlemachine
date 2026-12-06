alter table public.business_settings
add column minimum_scheduled_minutes_per_day integer not null default 120,
add column maximum_scheduled_minutes_per_day integer not null default 480,
add constraint business_settings_minimum_scheduled_minutes_per_day_check check (
    minimum_scheduled_minutes_per_day between 30 and 480
    and minimum_scheduled_minutes_per_day % 30 = 0
),
add constraint business_settings_maximum_scheduled_minutes_per_day_check check (
    maximum_scheduled_minutes_per_day between 30 and 480
    and maximum_scheduled_minutes_per_day % 30 = 0
),
add constraint business_settings_scheduled_minutes_per_day_order_check check (
    minimum_scheduled_minutes_per_day <= maximum_scheduled_minutes_per_day
);

comment on column public.business_settings.minimum_scheduled_minutes_per_day is
    'Minimum combined full scheduled duration for an employee on a worked day.';

comment on column public.business_settings.maximum_scheduled_minutes_per_day is
    'Maximum combined full scheduled duration for an employee on a worked day.';

create or replace function public.enforce_employee_scheduling_policy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    policy_minimum integer;
    policy_maximum integer;
begin
    perform pg_advisory_xact_lock(hashtextextended(new.business_id::text, 0));

    if new.maximum_scheduled_minutes_per_day is null then
        return new;
    end if;

    select minimum_scheduled_minutes_per_day, maximum_scheduled_minutes_per_day
      into policy_minimum, policy_maximum
      from public.business_settings
     where business_id = new.business_id;

    if not found then
        raise check_violation using message =
            'Employee scheduling policy requires business settings.';
    end if;

    if new.maximum_scheduled_minutes_per_day < policy_minimum
       or new.maximum_scheduled_minutes_per_day > policy_maximum then
        raise check_violation using message =
            'Employee maximum scheduled minutes must be within the business scheduling policy.';
    end if;

    return new;
end;
$$;

create trigger employees_enforce_scheduling_policy
before insert or update
on public.employees
for each row execute function public.enforce_employee_scheduling_policy();

create or replace function public.enforce_business_scheduling_policy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    conflicting_employee uuid;
begin
    perform pg_advisory_xact_lock(hashtextextended(new.business_id::text, 0));

    select id
      into conflicting_employee
      from public.employees
     where business_id = new.business_id
       and maximum_scheduled_minutes_per_day is not null
       and (
           maximum_scheduled_minutes_per_day < new.minimum_scheduled_minutes_per_day
           or maximum_scheduled_minutes_per_day > new.maximum_scheduled_minutes_per_day
       )
     order by id
     limit 1;

    if found then
        raise check_violation using message =
            'Business scheduling policy conflicts with employee ' || conflicting_employee::text || '.';
    end if;

    return new;
end;
$$;

create trigger business_settings_enforce_scheduling_policy
before insert or update
on public.business_settings
for each row execute function public.enforce_business_scheduling_policy();
