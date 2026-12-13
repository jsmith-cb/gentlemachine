create table public.business_calendar_events (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null references public.businesses(id) on delete cascade,
    event_date date not null,
    name text not null check (btrim(name) <> ''),
    classification text not null check (classification in ('public-holiday', 'business-event')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (business_id, id),
    unique (business_id, event_date, name, classification)
);

create table public.business_operating_exceptions (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null references public.businesses(id) on delete cascade,
    exception_date date not null,
    operating_status text not null check (operating_status in ('standard', 'closed', 'custom')),
    open_time time,
    close_time time,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (business_id, id),
    unique (business_id, exception_date),
    constraint business_operating_exceptions_hours_check check (
        (operating_status in ('standard', 'closed') and open_time is null and close_time is null)
        or
        (operating_status = 'custom' and open_time is not null and close_time is not null and close_time > open_time)
    )
);

create index business_calendar_events_business_date_idx
on public.business_calendar_events (business_id, event_date);

create index business_operating_exceptions_business_date_idx
on public.business_operating_exceptions (business_id, exception_date);

create trigger business_calendar_events_set_updated_at
before update on public.business_calendar_events
for each row execute function public.set_updated_at();

create trigger business_operating_exceptions_set_updated_at
before update on public.business_operating_exceptions
for each row execute function public.set_updated_at();

alter table public.business_calendar_events enable row level security;
alter table public.business_operating_exceptions enable row level security;

create policy "Managers can manage calendar events in their businesses"
on public.business_calendar_events
for all to authenticated
using (public.is_manager_of_business(business_id))
with check (public.is_manager_of_business(business_id));

create policy "Managers can manage operating exceptions in their businesses"
on public.business_operating_exceptions
for all to authenticated
using (public.is_manager_of_business(business_id))
with check (public.is_manager_of_business(business_id));

revoke all on table public.business_calendar_events from anon, public;
revoke all on table public.business_operating_exceptions from anon, public;
grant select, insert, update, delete on table public.business_calendar_events to authenticated;
grant select, insert, update, delete on table public.business_operating_exceptions to authenticated;

comment on table public.business_calendar_events is
    'Informational business calendar events. Public holiday classification does not determine operating status.';
comment on table public.business_operating_exceptions is
    'One authoritative date-specific operating-hours decision per business and date.';
