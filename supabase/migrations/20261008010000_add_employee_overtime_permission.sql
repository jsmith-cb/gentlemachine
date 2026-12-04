alter table public.employees
add column allow_overtime boolean not null default true;

comment on column public.employees.allow_overtime is
    'Allows explicit manager scheduling above the vacation-adjusted weekly contractual target; automation remains target-bounded.';
