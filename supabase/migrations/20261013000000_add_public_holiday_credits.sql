create table public.employee_public_holiday_credits (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null references public.businesses(id) on delete cascade,
    employee_id uuid not null,
    holiday_date date not null,
    credit_minutes integer,
    confirmed_at timestamptz,
    confirmed_by uuid references auth.users(id) on delete restrict,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (business_id, employee_id, holiday_date),
    constraint employee_public_holiday_credits_employee_fk
        foreign key (business_id, employee_id)
        references public.employees(business_id, id) on delete restrict,
    constraint employee_public_holiday_credits_resolution_check check (
        (credit_minutes is null and confirmed_at is null and confirmed_by is null)
        or
        (credit_minutes is not null and credit_minutes >= 0 and
            confirmed_at is not null and confirmed_by is not null)
    )
);

create index employee_public_holiday_credits_business_date_idx
on public.employee_public_holiday_credits (business_id, holiday_date);

create trigger employee_public_holiday_credits_set_updated_at
before update on public.employee_public_holiday_credits
for each row execute function public.set_updated_at();

alter table public.employee_public_holiday_credits enable row level security;
create policy "Managers can read public holiday credits in their businesses"
on public.employee_public_holiday_credits for select to authenticated
using (public.is_manager_of_business(business_id));
revoke all on table public.employee_public_holiday_credits from anon, public;
grant select on table public.employee_public_holiday_credits to authenticated;

create or replace function public.lock_business_holiday_date(
    target_business_id uuid, target_date date
) returns void language sql security definer set search_path = public, pg_temp as $$
    select pg_advisory_xact_lock(
        hashtextextended(target_business_id::text || ':' || target_date::text, 0)
    );
$$;
revoke all on function public.lock_business_holiday_date(uuid, date) from public, anon, authenticated;

create or replace function public.lock_business_holiday_applicability(target_business_id uuid)
returns void language sql security definer set search_path = public, pg_temp as $$
    select pg_advisory_xact_lock(hashtextextended(target_business_id::text || ':holiday-applicability', 0));
$$;
revoke all on function public.lock_business_holiday_applicability(uuid) from public, anon, authenticated;

create or replace function public.protect_public_holiday_credit_dependencies()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare old_holiday_removed boolean;
begin
    old_holiday_removed := old.classification = 'public-holiday' and (
        tg_op = 'DELETE' or new.classification <> 'public-holiday' or new.event_date <> old.event_date
    );
    if not old_holiday_removed then return case when tg_op = 'DELETE' then old else new end; end if;
    perform public.lock_business_holiday_applicability(old.business_id);
    perform public.lock_business_holiday_date(old.business_id, old.event_date);
    if not exists (
        select 1 from public.business_calendar_events event
        where event.business_id = old.business_id and event.event_date = old.event_date
          and event.classification = 'public-holiday' and event.id <> old.id
    ) and exists (
        select 1 from public.employee_public_holiday_credits credit
        where credit.business_id = old.business_id and credit.holiday_date = old.event_date
    ) then
        raise exception 'Remove this holiday and its applicability records together.' using errcode = '23503';
    end if;
    return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger business_calendar_events_protect_holiday_credits
before update or delete on public.business_calendar_events
for each row execute function public.protect_public_holiday_credit_dependencies();

create or replace function public.establish_public_holiday_applicability()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if new.classification <> 'public-holiday' then return new; end if;
    if tg_op = 'UPDATE' and old.classification = 'public-holiday' and
        old.event_date = new.event_date then return new; end if;
    perform public.lock_business_holiday_applicability(new.business_id);
    perform public.lock_business_holiday_date(new.business_id, new.event_date);
    insert into public.employee_public_holiday_credits (business_id, employee_id, holiday_date)
    select new.business_id, employee.id, new.event_date
    from public.employees employee
    where employee.business_id = new.business_id and employee.status = 'active'
    on conflict (business_id, employee_id, holiday_date) do nothing;
    return new;
end;
$$;
create trigger business_calendar_events_establish_holiday_applicability
after insert or update on public.business_calendar_events
for each row execute function public.establish_public_holiday_applicability();

create or replace function public.save_business_employee(
    target_business_id uuid, replacement_employee jsonb, applicable_from date
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
    target_employee_id uuid := (replacement_employee->>'id')::uuid;
    previous_status text;
    next_status text := replacement_employee->>'status';
    holiday record;
begin
    if not public.is_manager_of_business(target_business_id) then
        raise exception 'Not authorized to manage this business.' using errcode = '42501';
    end if;
    if applicable_from is null or next_status not in ('active', 'inactive') then
        raise exception 'Employee applicability input is invalid.' using errcode = '22023';
    end if;
    perform public.lock_business_holiday_applicability(target_business_id);
    if exists (select 1 from public.employees where id = target_employee_id and business_id <> target_business_id) then
        raise exception 'Employee belongs to another business.' using errcode = '23503';
    end if;
    select status into previous_status from public.employees
    where business_id = target_business_id and id = target_employee_id for update;

    insert into public.employees (
        id, business_id, employee_number, status, first_name, last_name, email,
        telephone_number, weekly_target_minutes, allow_overtime,
        maximum_scheduled_minutes_per_day, max_days_per_week, availability
    ) values (
        target_employee_id, target_business_id, replacement_employee->>'employee_number',
        next_status, replacement_employee->>'first_name', replacement_employee->>'last_name',
        nullif(replacement_employee->>'email', ''), nullif(replacement_employee->>'telephone_number', ''),
        (replacement_employee->>'weekly_target_minutes')::integer,
        (replacement_employee->>'allow_overtime')::boolean,
        case when replacement_employee->'maximum_scheduled_minutes_per_day' = 'null'::jsonb
            then null else (replacement_employee->>'maximum_scheduled_minutes_per_day')::integer end,
        (replacement_employee->>'max_days_per_week')::integer,
        replacement_employee->'availability'
    ) on conflict (id) do update set
        employee_number = excluded.employee_number, status = excluded.status,
        first_name = excluded.first_name, last_name = excluded.last_name,
        email = excluded.email, telephone_number = excluded.telephone_number,
        weekly_target_minutes = excluded.weekly_target_minutes,
        allow_overtime = excluded.allow_overtime,
        maximum_scheduled_minutes_per_day = excluded.maximum_scheduled_minutes_per_day,
        max_days_per_week = excluded.max_days_per_week, availability = excluded.availability;

    if next_status = 'inactive' then
        delete from public.employee_public_holiday_credits
        where business_id = target_business_id and employee_id = target_employee_id
          and credit_minutes is null;
    elsif previous_status is null or previous_status = 'inactive' then
        for holiday in
            select distinct event_date from public.business_calendar_events
            where business_id = target_business_id and classification = 'public-holiday'
              and event_date >= applicable_from order by event_date
        loop
            perform public.lock_business_holiday_date(target_business_id, holiday.event_date);
            insert into public.employee_public_holiday_credits (business_id, employee_id, holiday_date)
            values (target_business_id, target_employee_id, holiday.event_date)
            on conflict (business_id, employee_id, holiday_date) do nothing;
        end loop;
    end if;
end;
$$;
revoke all on function public.save_business_employee(uuid, jsonb, date) from public, anon;
grant execute on function public.save_business_employee(uuid, jsonb, date) to authenticated;
revoke insert, update on table public.employees from authenticated;

create or replace function public.save_public_holiday_credit_resolutions(
    target_business_id uuid, target_date date, resolutions jsonb
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare resolution jsonb; target_employee_id uuid; target_minutes integer;
begin
    if not public.is_manager_of_business(target_business_id) then
        raise exception 'Not authorized to manage this business.' using errcode = '42501';
    end if;
    if jsonb_typeof(resolutions) <> 'array' then
        raise exception 'Holiday resolutions must be an array.' using errcode = '22023';
    end if;
    perform public.lock_business_holiday_applicability(target_business_id);
    perform public.lock_business_holiday_date(target_business_id, target_date);
    if not exists (select 1 from public.business_calendar_events where business_id = target_business_id
        and event_date = target_date and classification = 'public-holiday') then
        raise exception 'The date is not a public holiday.' using errcode = '23503';
    end if;
    if (select count(*) from jsonb_array_elements(resolutions)) <>
       (select count(distinct value->>'employeeId') from jsonb_array_elements(resolutions)) then
        raise exception 'Holiday resolutions contain duplicate employees.' using errcode = '23505';
    end if;
    for resolution in select value from jsonb_array_elements(resolutions) loop
        target_employee_id := (resolution->>'employeeId')::uuid;
        if not (resolution ? 'creditMinutes') then
            raise exception 'Holiday resolution is missing creditMinutes.' using errcode = '22023';
        end if;
        if resolution->'creditMinutes' = 'null'::jsonb then
            if not exists (
                select 1 from public.employees employee
                where employee.business_id = target_business_id
                  and employee.id = target_employee_id
                  and employee.status = 'active'
            ) then
                raise exception 'A confirmed holiday credit for an inactive employee cannot be cleared.'
                    using errcode = '23514';
            end if;
            update public.employee_public_holiday_credits set credit_minutes = null,
                confirmed_at = null, confirmed_by = null
            where business_id = target_business_id and employee_id = target_employee_id
              and holiday_date = target_date;
        else
            if jsonb_typeof(resolution->'creditMinutes') <> 'number' or
                (resolution->>'creditMinutes') !~ '^\d+$' then
                raise exception 'Holiday credit must be a non-negative integer.' using errcode = '22023';
            end if;
            target_minutes := (resolution->>'creditMinutes')::integer;
            update public.employee_public_holiday_credits set credit_minutes = target_minutes,
                confirmed_at = now(), confirmed_by = auth.uid()
            where business_id = target_business_id and employee_id = target_employee_id
              and holiday_date = target_date;
        end if;
        if not found then raise exception 'Employee is not applicable to this public holiday.' using errcode = '23503'; end if;
    end loop;
end;
$$;
revoke all on function public.save_public_holiday_credit_resolutions(uuid, date, jsonb) from public, anon;
grant execute on function public.save_public_holiday_credit_resolutions(uuid, date, jsonb) to authenticated;

create or replace function public.delete_business_calendar_event(
    target_business_id uuid, target_event_id uuid, remove_final_holiday_applicability boolean default false
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare target_event public.business_calendar_events%rowtype; final_holiday boolean;
begin
    if not public.is_manager_of_business(target_business_id) then
        raise exception 'Not authorized to manage this business.' using errcode = '42501';
    end if;
    select * into target_event from public.business_calendar_events
    where business_id = target_business_id and id = target_event_id for update;
    if not found then raise exception 'Calendar event was not found.' using errcode = 'P0002'; end if;
    perform public.lock_business_holiday_applicability(target_business_id);
    if target_event.classification = 'public-holiday' then
        perform public.lock_business_holiday_date(target_business_id, target_event.event_date);
        final_holiday := not exists (select 1 from public.business_calendar_events
            where business_id = target_business_id and event_date = target_event.event_date
              and classification = 'public-holiday' and id <> target_event_id);
        if final_holiday and exists (select 1 from public.employee_public_holiday_credits
            where business_id = target_business_id and holiday_date = target_event.event_date) then
            if not remove_final_holiday_applicability then
                raise exception 'This holiday has employee credit requirements. Confirm their removal first.' using errcode = '23503';
            end if;
            delete from public.employee_public_holiday_credits
            where business_id = target_business_id and holiday_date = target_event.event_date;
        end if;
    end if;
    delete from public.business_calendar_events where id = target_event_id;
end;
$$;
revoke all on function public.delete_business_calendar_event(uuid, uuid, boolean) from public, anon;
grant execute on function public.delete_business_calendar_event(uuid, uuid, boolean) to authenticated;

insert into public.employee_public_holiday_credits (business_id, employee_id, holiday_date)
select event.business_id, employee.id, event.event_date
from public.business_calendar_events event
join public.employees employee on employee.business_id = event.business_id
where event.classification = 'public-holiday' and employee.status = 'active'
group by event.business_id, employee.id, event.event_date
on conflict (business_id, employee_id, holiday_date) do nothing;

comment on table public.employee_public_holiday_credits is
    'Employee/date holiday applicability and contractual resolution. NULL credit is unresolved; zero is explicitly resolved without credit.';
