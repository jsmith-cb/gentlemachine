begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(150);

select has_table('public', 'businesses', 'businesses exists');
select has_table('public', 'business_memberships', 'business_memberships exists');
select has_table('public', 'employees', 'employees exists');
select has_table('public', 'shifts', 'shifts exists');
select has_table('public', 'vacations', 'vacations exists');
select has_table('public', 'business_settings', 'business_settings exists');
select has_table('public', 'business_calendar_events', 'business calendar events exist');
select has_table('public', 'business_operating_exceptions', 'business operating exceptions exist');
select has_table('public', 'employee_public_holiday_credits', 'public holiday applicability and credits exist');
select has_column(
    'public', 'business_calendar_events', 'classification',
    'business calendar events classify public holidays independently of operating status'
);
select has_column(
    'public', 'business_operating_exceptions', 'operating_status',
    'business operating exceptions contain the authoritative date-specific status'
);
select has_column(
    'public', 'business_settings', 'minimum_scheduled_minutes_per_day',
    'business settings has a canonical minimum daily scheduling boundary'
);
select has_column(
    'public', 'business_settings', 'maximum_scheduled_minutes_per_day',
    'business settings has a canonical maximum daily scheduling boundary'
);
select has_column(
    'public', 'business_settings', 'break_policy',
    'business settings has a canonical break policy'
);
select has_column(
    'public', 'employees', 'allow_overtime',
    'employees have a canonical overtime permission'
);
select has_table('public', 'employee_access', 'employee_access exists');
select has_index(
    'public',
    'employees',
    'employees_business_employee_number_ci_uidx',
    'employees has case-insensitive business employee-number identity protection'
);

select ok(
    (select relrowsecurity from pg_class where oid = 'public.businesses'::regclass),
    'businesses has RLS enabled'
);
select ok(
    (select relrowsecurity from pg_class where oid = 'public.business_memberships'::regclass),
    'business_memberships has RLS enabled'
);
select ok(
    (select relrowsecurity from pg_class where oid = 'public.employees'::regclass),
    'employees has RLS enabled'
);
select ok(
    (select relrowsecurity from pg_class where oid = 'public.shifts'::regclass),
    'shifts has RLS enabled'
);
select ok(
    (select relrowsecurity from pg_class where oid = 'public.vacations'::regclass),
    'vacations has RLS enabled'
);
select ok(
    (select relrowsecurity from pg_class where oid = 'public.business_settings'::regclass),
    'business_settings has RLS enabled'
);
select ok(
    (select relrowsecurity from pg_class where oid = 'public.employee_access'::regclass),
    'employee_access has RLS enabled'
);
select ok(
    (select relrowsecurity from pg_class where oid = 'public.employee_public_holiday_credits'::regclass),
    'public holiday credits have RLS enabled'
);

insert into auth.users (id, aud, role, email)
values
    ('10000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'manager-a@example.invalid'),
    ('10000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'manager-b@example.invalid'),
    ('10000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'outsider@example.invalid'),
    ('10000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 'employee-a@example.invalid'),
    ('10000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 'employee-b@example.invalid'),
    ('10000000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', 'employee-record@example.invalid');

insert into public.businesses (id, name)
values
    ('20000000-0000-0000-0000-000000000001', 'Business A'),
    ('20000000-0000-0000-0000-000000000002', 'Business B');

insert into public.business_memberships (business_id, auth_user_id, role)
values
    ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'manager'),
    ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'manager');

insert into public.employees (
    id,
    business_id,
    employee_number,
    first_name,
    last_name,
    weekly_target_minutes,
    max_days_per_week,
    availability
)
values
    (
        '30000000-0000-0000-0000-000000000001',
        '20000000-0000-0000-0000-000000000001',
        'A-1',
        'Employee',
        'A',
        2400,
        5,
        '{"days":[1,2,3,4,5]}'
    ),
    (
        '30000000-0000-0000-0000-000000000002',
        '20000000-0000-0000-0000-000000000002',
        'B-1',
        'Employee',
        'B',
        2400,
        5,
        '{"days":[1,2,3,4,5]}'
    ),
    (
        '30000000-0000-0000-0000-000000000003',
        '20000000-0000-0000-0000-000000000001',
        'A-3',
        'Manager',
        'Employee',
        2400,
        5,
        '{"days":[1,2,3,4,5]}'
    );

update public.employees
set email = 'employee-record@example.invalid'
where id = '30000000-0000-0000-0000-000000000001';

insert into public.shifts (business_id, id, employee_id, shift_date, start_time, end_time)
values
    (
        '20000000-0000-0000-0000-000000000001',
        'shift-a',
        '30000000-0000-0000-0000-000000000001',
        '2026-10-01',
        '09:00',
        '17:00'
    ),
    (
        '20000000-0000-0000-0000-000000000002',
        'shift-b',
        '30000000-0000-0000-0000-000000000002',
        '2026-10-01',
        '09:00',
        '17:00'
    ),
    (
        '20000000-0000-0000-0000-000000000001',
        'shift-dual',
        '30000000-0000-0000-0000-000000000003',
        '2026-10-02',
        '10:00',
        '14:00'
    );

insert into public.employee_access (employee_id, business_id, auth_user_id, access_enabled)
values
    ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000004', true),
    ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000005', true),
    ('30000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', true);

insert into public.vacations (id, business_id, employee_id, start_date, end_date)
values
    (
        '40000000-0000-0000-0000-000000000001',
        '20000000-0000-0000-0000-000000000001',
        '30000000-0000-0000-0000-000000000001',
        '2026-10-12',
        '2026-10-16'
    ),
    (
        '40000000-0000-0000-0000-000000000002',
        '20000000-0000-0000-0000-000000000002',
        '30000000-0000-0000-0000-000000000002',
        '2026-10-12',
        '2026-10-16'
    );

insert into public.business_settings (business_id, store_hours, soft_rules)
values
    (
        '20000000-0000-0000-0000-000000000001',
        '{"days":[]}',
        '{"oneWeekendOffPerMonth":false}'
    ),
    (
        '20000000-0000-0000-0000-000000000002',
        '{"days":[]}',
        '{"oneWeekendOffPerMonth":false}'
    );

insert into public.business_calendar_events (business_id, event_date, name, classification)
values
    ('20000000-0000-0000-0000-000000000001', '2026-12-25', 'Holiday A', 'public-holiday'),
    ('20000000-0000-0000-0000-000000000002', '2026-12-25', 'Holiday B', 'public-holiday');

insert into public.business_operating_exceptions (business_id, exception_date, operating_status)
values
    ('20000000-0000-0000-0000-000000000001', '2026-12-25', 'closed'),
    ('20000000-0000-0000-0000-000000000002', '2026-12-25', 'closed');

set local role authenticated;
select set_config(
    'request.jwt.claim.sub',
    '10000000-0000-0000-0000-000000000001',
    true
);

select is((select count(*) from public.businesses), 1::bigint, 'manager A reads only Business A');
select is((select count(*) from public.business_memberships), 1::bigint, 'manager A reads only Business A memberships');
select is((select count(*) from public.employees), 2::bigint, 'manager A reads only Business A employees');
select is(
    (select count(*) from public.employees where allow_overtime),
    2::bigint,
    'existing and newly inserted employees allow overtime by default'
);
select lives_ok(
    $$ select public.save_business_employee(
        business_id,
        (to_jsonb(employee) - 'business_id' - 'created_at' - 'updated_at') || '{"allow_overtime":false}'::jsonb,
        current_date
    ) from public.employees employee where employee_number = 'A-1' $$,
    'manager may disable overtime for an employee in their business'
);
select is(
    (select allow_overtime from public.employees where employee_number = 'A-1'),
    false,
    'employee overtime permission is retrievable after update'
);
select is((select count(*) from public.shifts), 2::bigint, 'manager A reads only Business A shifts');
select is((select count(*) from public.vacations), 1::bigint, 'manager A reads only Business A vacations');
select is((select count(*) from public.business_settings), 1::bigint, 'manager A reads only Business A settings');
select is((select count(*) from public.business_calendar_events), 1::bigint,
    'manager A reads only Business A calendar events');
select is((select count(*) from public.business_operating_exceptions), 1::bigint,
    'manager A reads only Business A operating exceptions');
select is(
    (select minimum_scheduled_minutes_per_day from public.business_settings),
    120,
    'existing and newly inserted settings receive the 120-minute default'
);
select is(
    (select maximum_scheduled_minutes_per_day from public.business_settings),
    480,
    'existing and newly inserted settings receive the 480-minute maximum default'
);
select lives_ok(
    $$ update public.business_settings set minimum_scheduled_minutes_per_day = 240 $$,
    'manager may update the canonical minimum daily scheduling boundary'
);
select is(
    (select minimum_scheduled_minutes_per_day from public.business_settings),
    240,
    'updated minimum daily scheduling boundary is retrievable'
);
select lives_ok(
    $$ update public.business_settings set maximum_scheduled_minutes_per_day = 240 $$,
    'maximum daily scheduling boundary may equal the configured minimum'
);
select is(
    (select maximum_scheduled_minutes_per_day from public.business_settings),
    240,
    'updated maximum daily scheduling boundary is retrievable'
);
select lives_ok(
    $$ update public.business_settings set maximum_scheduled_minutes_per_day = 480 $$,
    'maximum daily scheduling boundary may exceed the configured minimum'
);
select throws_ok(
    $$ update public.business_settings set maximum_scheduled_minutes_per_day = 210 $$,
    '23514',
    null,
    'maximum daily scheduling boundary cannot be shorter than its minimum'
);
select throws_ok(
    $$ update public.business_settings set maximum_scheduled_minutes_per_day = 45 $$,
    '23514',
    null,
    'maximum daily scheduling boundary must use 30-minute increments'
);
select throws_ok(
    $$ update public.business_settings set maximum_scheduled_minutes_per_day = 510 $$,
    '23514',
    null,
    'maximum daily scheduling boundary cannot exceed eight hours'
);
select throws_ok(
    $$ update public.business_settings set maximum_scheduled_minutes_per_day = null $$,
    '23502',
    null,
    'maximum daily scheduling boundary is required'
);
select throws_ok(
    $$ update public.business_settings set minimum_scheduled_minutes_per_day = 45 $$,
    '23514',
    null,
    'minimum daily scheduling boundary must use 30-minute increments within its range'
);
select lives_ok(
    $$ select public.save_business_employee(
        business_id,
        (to_jsonb(employee) - 'business_id' - 'created_at' - 'updated_at') ||
            '{"maximum_scheduled_minutes_per_day":300}'::jsonb,
        current_date
    ) from public.employees employee where employee_number = 'A-1' $$,
    'employee maximum may be a more restrictive value within the business policy'
);
select throws_ok(
    $$ select public.save_business_employee(
        business_id,
        (to_jsonb(employee) - 'business_id' - 'created_at' - 'updated_at') ||
            '{"maximum_scheduled_minutes_per_day":210}'::jsonb,
        current_date
    ) from public.employees employee where employee_number = 'A-1' $$,
    '23514', null,
    'employee maximum cannot be shorter than the business minimum'
);
select throws_ok(
    $$ select public.save_business_employee(
        business_id,
        (to_jsonb(employee) - 'business_id' - 'created_at' - 'updated_at') ||
            '{"maximum_scheduled_minutes_per_day":510}'::jsonb,
        current_date
    ) from public.employees employee where employee_number = 'A-1' $$,
    '23514', null,
    'employee maximum cannot exceed the business maximum'
);
select throws_ok(
    $$ update public.business_settings set minimum_scheduled_minutes_per_day = 330 $$,
    '23514', null,
    'business minimum cannot invalidate an explicit employee maximum'
);
select throws_ok(
    $$ update public.business_settings set maximum_scheduled_minutes_per_day = 270 $$,
    '23514', null,
    'business maximum cannot invalidate an explicit employee maximum'
);
select lives_ok(
    $$ update public.business_settings set minimum_scheduled_minutes_per_day = 300, maximum_scheduled_minutes_per_day = 300 $$,
    'business boundaries may equal an explicit employee maximum'
);
select lives_ok(
    $$ select public.save_business_employee(
        business_id,
        (to_jsonb(employee) - 'business_id' - 'created_at' - 'updated_at') ||
            '{"maximum_scheduled_minutes_per_day":null}'::jsonb,
        current_date
    ) from public.employees employee where employee_number = 'A-1';
       update public.business_settings set minimum_scheduled_minutes_per_day = 120, maximum_scheduled_minutes_per_day = 480 $$,
    'employee may return to inheritance and the business may restore default boundaries'
);
select is(
    (select break_policy->>'contractualContributionMode' from public.business_settings),
    'include-breaks',
    'existing and newly inserted settings include breaks in contractual hours by default'
);
select is(
    (select jsonb_array_length(break_policy->'rules') from public.business_settings),
    4,
    'the canonical default policy contains the four established break thresholds'
);
select lives_ok(
    $$ update public.business_settings set break_policy = '{"contractualContributionMode":"exclude-breaks","rules":[]}'::jsonb $$,
    'manager may persist an empty valid break policy for their business'
);
select throws_ok(
    $$ update public.business_settings set break_policy = '{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":300,"breakMinutes":15},{"minimumShiftMinutes":300,"breakMinutes":30}]}'::jsonb $$,
    '23514', null,
    'database rejects duplicate break thresholds'
);

create function pg_temp.break_policy_constraint_accepts(candidate jsonb)
returns boolean
language plpgsql
as $$
begin
    update public.business_settings set break_policy = candidate;
    return true;
exception
    when check_violation then return false;
end;
$$;

select ok(
    not pg_temp.break_policy_constraint_accepts(candidate),
    description
)
from (values
    ('{"rules":[]}'::jsonb, 'break-policy CHECK rejects a missing contractual mode'),
    ('{"contractualContributionMode":null,"rules":[]}'::jsonb, 'break-policy CHECK rejects a null contractual mode'),
    ('{"contractualContributionMode":"unsupported","rules":[]}'::jsonb, 'break-policy CHECK rejects an unsupported contractual mode'),
    ('{"contractualContributionMode":"include-breaks"}'::jsonb, 'break-policy CHECK rejects missing rules'),
    ('{"contractualContributionMode":"include-breaks","rules":null}'::jsonb, 'break-policy CHECK rejects null rules'),
    ('{"contractualContributionMode":"include-breaks","rules":{}}'::jsonb, 'break-policy CHECK rejects non-array rules'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"breakMinutes":15}]}'::jsonb, 'break-policy CHECK rejects a missing threshold'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":300}]}'::jsonb, 'break-policy CHECK rejects a missing break duration'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":null,"breakMinutes":15}]}'::jsonb, 'break-policy CHECK rejects a null threshold'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":300,"breakMinutes":null}]}'::jsonb, 'break-policy CHECK rejects a null break duration'),
    ('{"contractualContributionMode":"include-breaks","rules":[30]}'::jsonb, 'break-policy CHECK rejects a non-object rule'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":300.5,"breakMinutes":15}]}'::jsonb, 'break-policy CHECK rejects a fractional threshold'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":300,"breakMinutes":15.5}]}'::jsonb, 'break-policy CHECK rejects a fractional break duration'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":0,"breakMinutes":0}]}'::jsonb, 'break-policy CHECK rejects a threshold below range'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":481,"breakMinutes":15}]}'::jsonb, 'break-policy CHECK rejects a threshold above range'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":300,"breakMinutes":0}]}'::jsonb, 'break-policy CHECK rejects a zero-minute break duration'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":300,"breakMinutes":-1}]}'::jsonb, 'break-policy CHECK rejects a negative break duration'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":300,"breakMinutes":17}]}'::jsonb, 'break-policy CHECK rejects an unsupported break duration'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":300,"breakMinutes":300}]}'::jsonb, 'break-policy CHECK rejects a break equal to its threshold'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":300,"breakMinutes":301}]}'::jsonb, 'break-policy CHECK rejects a break greater than its threshold')
) as malformed(candidate, description);

select ok(
    pg_temp.break_policy_constraint_accepts(candidate),
    description
)
from (values
    ('{"contractualContributionMode":"include-breaks","rules":[]}'::jsonb, 'break-policy CHECK accepts include-breaks mode and an empty collection'),
    ('{"contractualContributionMode":"exclude-breaks","rules":[]}'::jsonb, 'break-policy CHECK accepts exclude-breaks mode'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":480,"breakMinutes":75}]}'::jsonb, 'break-policy CHECK accepts a supported 75-minute break'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":480,"breakMinutes":90}]}'::jsonb, 'break-policy CHECK accepts a supported 90-minute break'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":480,"breakMinutes":120}]}'::jsonb, 'break-policy CHECK accepts the largest supported break duration'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":480,"breakMinutes":60},{"minimumShiftMinutes":300,"breakMinutes":15}]}'::jsonb, 'break-policy CHECK accepts valid unordered rules'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":300.0,"breakMinutes":15.0}]}'::jsonb, 'break-policy CHECK accepts numerically integral JSON values'),
    ('{"contractualContributionMode":"include-breaks","rules":[{"minimumShiftMinutes":300,"breakMinutes":15},{"minimumShiftMinutes":360,"breakMinutes":30},{"minimumShiftMinutes":420,"breakMinutes":45},{"minimumShiftMinutes":480,"breakMinutes":60}]}'::jsonb, 'break-policy CHECK accepts the canonical default policy')
) as valid(candidate, description);

select throws_ok(
    $$
        select public.save_business_employee(
            '20000000-0000-0000-0000-000000000002',
            '{"id":"30000000-0000-0000-0000-000000000004","employee_number":"DENIED","status":"active","first_name":"Denied","last_name":"Employee","email":null,"telephone_number":null,"weekly_target_minutes":0,"allow_overtime":false,"maximum_scheduled_minutes_per_day":null,"max_days_per_week":1,"availability":{"days":[]}}'::jsonb,
            current_date
        )
    $$,
    '42501',
    null,
    'manager A cannot insert an employee into Business B'
);

select results_eq(
    $$
        select public.save_business_employee(
            '20000000-0000-0000-0000-000000000002',
            (to_jsonb(employee) - 'business_id' - 'created_at' - 'updated_at') ||
                '{"first_name":"Hidden update"}'::jsonb,
            current_date
        ) from public.employees employee
        where business_id = '20000000-0000-0000-0000-000000000002'
    $$,
    $$ select null::void where false $$,
    'manager A cannot update an employee in Business B'
);

select lives_ok(
    $$
        select public.save_business_employee(
            '20000000-0000-0000-0000-000000000001',
            '{"id":"30000000-0000-0000-0000-000000000004","employee_number":"A-2","status":"active","first_name":"Allowed","last_name":"Employee","email":null,"telephone_number":null,"weekly_target_minutes":0,"allow_overtime":false,"maximum_scheduled_minutes_per_day":null,"max_days_per_week":1,"availability":{"days":[]}}'::jsonb,
            current_date
        )
    $$,
    'manager A can insert an employee into Business A'
);

select throws_ok(
    $$
        select public.save_business_employee(
            '20000000-0000-0000-0000-000000000001',
            '{"id":"30000000-0000-0000-0000-000000000005","employee_number":"a-2","status":"active","first_name":"Duplicate","last_name":"Employee","email":null,"telephone_number":null,"weekly_target_minutes":0,"allow_overtime":false,"maximum_scheduled_minutes_per_day":null,"max_days_per_week":1,"availability":{"days":[]}}'::jsonb,
            current_date
        )
    $$,
    '23505',
    null,
    'employee numbers are unique within a business without regard to case'
);

select throws_ok(
    $$
        insert into public.shifts (
            business_id,
            id,
            employee_id,
            shift_date,
            start_time,
            end_time
        ) values (
            '20000000-0000-0000-0000-000000000001',
            'cross-business-shift',
            '30000000-0000-0000-0000-000000000002',
            '2026-10-02',
            '09:00',
            '17:00'
        )
    $$,
    '23503',
    null,
    'a shift cannot reference an employee from another business'
);

select lives_ok(
    $$
        select public.replace_business_shifts(
            '20000000-0000-0000-0000-000000000001',
            '[{
                "id":"replacement-a",
                "employee_id":"30000000-0000-0000-0000-000000000001",
                "shift_date":"2026-10-03",
                "start_time":"10:00",
                "end_time":"16:00"
            }]'::jsonb
        )
    $$,
    'manager A can atomically replace Business A shifts'
);

select is(
    (select count(*) from public.shifts where id = 'replacement-a'),
    1::bigint,
    'atomic replacement commits the planned Business A shift'
);

select throws_ok(
    $$
        select public.replace_business_shifts(
            '20000000-0000-0000-0000-000000000002',
            '[]'::jsonb
        )
    $$,
    '42501',
    null,
    'manager A cannot replace Business B shifts even with an empty collection'
);

select throws_ok(
    $$
        select public.replace_business_shifts(
            '20000000-0000-0000-0000-000000000001',
            '[{
                "id":"invalid-cross-business",
                "employee_id":"30000000-0000-0000-0000-000000000002",
                "shift_date":"2026-10-03",
                "start_time":"10:00",
                "end_time":"16:00"
            }]'::jsonb
        )
    $$,
    '23503',
    null,
    'atomic replacement preserves cross-business employee integrity'
);

select set_config(
    'request.jwt.claim.sub',
    '10000000-0000-0000-0000-000000000003',
    true
);
select is((select count(*) from public.businesses), 0::bigint, 'a user without membership reads no businesses');

select set_config(
    'request.jwt.claim.sub',
    '10000000-0000-0000-0000-000000000002',
    true
);
select is((select count(*) from public.businesses), 1::bigint, 'manager B reads only Business B');

reset role;

select throws_ok(
    $$
        insert into public.vacations (
            business_id,
            employee_id,
            start_date,
            end_date
        ) values (
            '20000000-0000-0000-0000-000000000001',
            '30000000-0000-0000-0000-000000000002',
            '2026-10-19',
            '2026-10-20'
        )
    $$,
    '23503',
    null,
    'a vacation cannot reference an employee from another business even without RLS'
);

select is(
    (select pg_catalog.oidvectortypes(procedure.proargtypes)
     from pg_catalog.pg_proc procedure
     join pg_catalog.pg_namespace namespace on namespace.oid = procedure.pronamespace
     where namespace.nspname = 'public' and procedure.proname = 'get_my_schedule'),
    'integer, integer',
    'employee schedule retrieval accepts only a period and no Employee identity'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000006', true);
select throws_ok(
    $$ select public.get_my_schedule(2026, 10) $$,
    '42501', null,
    'an Employee email without explicit access grants no schedule access'
);

select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000004', true);
select is(public.is_manager_of_business('20000000-0000-0000-0000-000000000001'), false,
    'employee access does not grant manager authorization');
select is(
    public.get_my_schedule(2026, 10) #>> '{employee,id}',
    '30000000-0000-0000-0000-000000000001',
    'employee Auth identity resolves to the intended Employee identity'
);
select is(
    public.get_my_schedule(2026, 10) #>> '{shifts,0,id}',
    'replacement-a',
    'employee reads only their own canonical schedule'
);
select is((select count(*) from public.businesses), 0::bigint,
    'employee cannot directly read businesses');
select is((select count(*) from public.employees), 0::bigint,
    'employee cannot directly read Team data');
select is((select count(*) from public.shifts), 0::bigint,
    'employee cannot directly read canonical shifts');
select is((select count(*) from public.vacations), 0::bigint,
    'employee cannot directly read vacations');
select is((select count(*) from public.business_settings), 0::bigint,
    'employee cannot directly read manager Settings');
select is((select count(*) from public.business_calendar_events), 0::bigint,
    'employee cannot directly read business calendar events');
select is((select count(*) from public.business_operating_exceptions), 0::bigint,
    'employee cannot directly read operating exceptions');
select is((select count(*) from public.employee_access), 0::bigint,
    'employee cannot directly read employee-access records');

select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000005', true);
select is(
    public.get_my_schedule(2026, 10) #>> '{employee,id}',
    '30000000-0000-0000-0000-000000000002',
    'employee in another business resolves only to their own Employee identity'
);
select is(
    public.get_my_schedule(2026, 10) #>> '{shifts,0,id}',
    'shift-b',
    'employee in another business reads only their own business schedule'
);
select ok(
    not (public.get_my_schedule(2026, 10) ?| array['email', 'vacations', 'settings', 'employees']),
    'employee schedule projection excludes unrelated manager-facing data'
);

select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);
select is((select count(*) from public.businesses), 1::bigint,
    'manager and Employee identity retains manager authorization on manager surface');
select is(
    public.get_my_schedule(2026, 10) #>> '{employee,id}',
    '30000000-0000-0000-0000-000000000003',
    'manager and Employee identity can also use employee schedule access'
);
select lives_ok(
    $$ select public.disable_employee_access('30000000-0000-0000-0000-000000000003') $$,
    'manager can disable access for an Employee in their business'
);
select throws_ok(
    $$ select public.get_my_schedule(2026, 10) $$,
    '42501', null,
    'disabled employee access prevents schedule retrieval'
);
select throws_ok(
    $$ select public.disable_employee_access('30000000-0000-0000-0000-000000000002') $$,
    '42501', null,
    'manager cannot disable access for an Employee in another business'
);

reset role;
update public.employees set status = 'inactive'
where id = '30000000-0000-0000-0000-000000000001';
select is(
    (select access_enabled from public.employee_access where employee_id = '30000000-0000-0000-0000-000000000001'),
    false,
    'making an Employee inactive automatically disables portal access'
);
update public.employees set status = 'active'
where id = '30000000-0000-0000-0000-000000000001';
select is(
    (select access_enabled from public.employee_access where employee_id = '30000000-0000-0000-0000-000000000001'),
    false,
    'reactivating an Employee does not restore portal access'
);
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000004', true);
select throws_ok(
    $$ select public.get_my_schedule(2026, 10) $$,
    '42501', null,
    'inactive-triggered access revocation prevents subsequent schedule retrieval'
);

reset role;

select lives_ok(
    $$
        insert into public.business_calendar_events (
            id, business_id, event_date, name, classification
        ) values (
            '81000000-0000-0000-0000-000000000001',
            '20000000-0000-0000-0000-000000000001',
            '2027-01-01', 'Test public holiday', 'public-holiday'
        )
    $$,
    'adding a public holiday atomically establishes employee applicability'
);
select is(
    (select count(*) from public.employee_public_holiday_credits
     where business_id = '20000000-0000-0000-0000-000000000001'
       and holiday_date = '2027-01-01' and credit_minutes is null),
    3::bigint,
    'all currently active employees start unresolved for the public holiday'
);
select throws_ok(
    $$
        insert into public.employee_public_holiday_credits (
            business_id, employee_id, holiday_date, credit_minutes
        ) values (
            '20000000-0000-0000-0000-000000000002',
            '30000000-0000-0000-0000-000000000002',
            '2027-01-01', 0
        )
    $$,
    '23514', null,
    'a resolved holiday credit requires confirmation metadata'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);
select is(
    (select count(*) from public.employee_public_holiday_credits
     where holiday_date = '2027-01-01'),
    3::bigint,
    'a manager reads holiday applicability only for their business'
);
select lives_ok(
    $$ select public.save_public_holiday_credit_resolutions(
        '20000000-0000-0000-0000-000000000001', '2027-01-01',
        '[{"employeeId":"30000000-0000-0000-0000-000000000001","creditMinutes":420}]'::jsonb
    ) $$,
    'a manager can confirm an applicable employee holiday credit'
);
select ok(
    (select credit_minutes = 420 and confirmed_at is not null and
        confirmed_by = '10000000-0000-0000-0000-000000000001'
     from public.employee_public_holiday_credits
     where employee_id = '30000000-0000-0000-0000-000000000001'
       and holiday_date = '2027-01-01'),
    'a confirmed credit stores its value and authenticated confirmation metadata'
);
select lives_ok(
    $$ select public.save_public_holiday_credit_resolutions(
        '20000000-0000-0000-0000-000000000001', '2027-01-01',
        '[{"employeeId":"30000000-0000-0000-0000-000000000001","creditMinutes":null}]'::jsonb
    ) $$,
    'clearing a confirmed credit returns the applicable record to unresolved'
);
select ok(
    (select credit_minutes is null and confirmed_at is null and confirmed_by is null
     from public.employee_public_holiday_credits
     where employee_id = '30000000-0000-0000-0000-000000000001'
       and holiday_date = '2027-01-01'),
    'an unresolved applicability record contains no confirmation metadata'
);
select lives_ok(
    $$ select public.save_business_employee(
        '20000000-0000-0000-0000-000000000001',
        '{"id":"30000000-0000-0000-0000-000000000006","employee_number":"HOLIDAY-LIFECYCLE","status":"inactive","first_name":"Holiday","last_name":"Lifecycle","email":null,"telephone_number":null,"weekly_target_minutes":0,"allow_overtime":false,"maximum_scheduled_minutes_per_day":null,"max_days_per_week":1,"availability":{"days":[]}}'::jsonb,
        '2027-01-02'
    ) $$,
    'creating an inactive employee does not establish holiday applicability'
);
select is(
    (select count(*) from public.employee_public_holiday_credits
     where employee_id = '30000000-0000-0000-0000-000000000006'),
    0::bigint,
    'an inactive employee has no unresolved applicability'
);
select lives_ok(
    $$ select public.save_business_employee(
        '20000000-0000-0000-0000-000000000001',
        (to_jsonb(employee) - 'business_id' - 'created_at' - 'updated_at') || '{"status":"active"}'::jsonb,
        '2027-01-02'
    ) from public.employees employee
      where id = '30000000-0000-0000-0000-000000000006' $$,
    'reactivation accepts the validated application-local applicability date'
);
select is(
    (select count(*) from public.employee_public_holiday_credits
     where employee_id = '30000000-0000-0000-0000-000000000006'),
    0::bigint,
    'reactivation does not create applicability for a holiday before the supplied date'
);
select lives_ok(
    $$ select public.save_business_employee(
        '20000000-0000-0000-0000-000000000001',
        (to_jsonb(employee) - 'business_id' - 'created_at' - 'updated_at') || '{"status":"inactive"}'::jsonb,
        '2027-01-01'
    ) from public.employees employee
      where id = '30000000-0000-0000-0000-000000000006';
       select public.save_business_employee(
        '20000000-0000-0000-0000-000000000001',
        (to_jsonb(employee) - 'business_id' - 'created_at' - 'updated_at') || '{"status":"active"}'::jsonb,
        '2027-01-01'
    ) from public.employees employee
      where id = '30000000-0000-0000-0000-000000000006' $$,
    'reactivation establishes applicability for holidays on the supplied date'
);
select is(
    (select count(*) from public.employee_public_holiday_credits
     where employee_id = '30000000-0000-0000-0000-000000000006'
       and holiday_date = '2027-01-01' and credit_minutes is null),
    1::bigint,
    'reactivated employee applicability is explicitly unresolved'
);
select lives_ok(
    $$ select public.save_business_employee(
        '20000000-0000-0000-0000-000000000001',
        (to_jsonb(employee) - 'business_id' - 'created_at' - 'updated_at') || '{"status":"inactive"}'::jsonb,
        '2027-01-01'
    ) from public.employees employee
      where id = '30000000-0000-0000-0000-000000000006' $$,
    'inactivation atomically removes unresolved applicability'
);
select is(
    (select count(*) from public.employee_public_holiday_credits
     where employee_id = '30000000-0000-0000-0000-000000000006'),
    0::bigint,
    'inactivation leaves no unresolved employee holiday requirement'
);
select lives_ok(
    $$ select public.save_business_employee(
        '20000000-0000-0000-0000-000000000001',
        (to_jsonb(employee) - 'business_id' - 'created_at' - 'updated_at') || '{"status":"active"}'::jsonb,
        '2027-01-01'
    ) from public.employees employee
      where id = '30000000-0000-0000-0000-000000000006';
       select public.save_public_holiday_credit_resolutions(
        '20000000-0000-0000-0000-000000000001', '2027-01-01',
        '[{"employeeId":"30000000-0000-0000-0000-000000000006","creditMinutes":60}]'::jsonb
    ) $$,
    'a reactivated employee holiday credit can be confirmed'
);
select lives_ok(
    $$ select public.save_business_employee(
        '20000000-0000-0000-0000-000000000001',
        (to_jsonb(employee) - 'business_id' - 'created_at' - 'updated_at') || '{"status":"inactive"}'::jsonb,
        '2027-01-01'
    ) from public.employees employee
      where id = '30000000-0000-0000-0000-000000000006' $$,
    'inactivation preserves a confirmed holiday decision'
);
select is(
    (select credit_minutes from public.employee_public_holiday_credits
     where employee_id = '30000000-0000-0000-0000-000000000006'
       and holiday_date = '2027-01-01'),
    60,
    'the inactive employee retains the confirmed credit'
);
select throws_ok(
    $$ select public.save_public_holiday_credit_resolutions(
        '20000000-0000-0000-0000-000000000001', '2027-01-01',
        '[{"employeeId":"30000000-0000-0000-0000-000000000006","creditMinutes":null}]'::jsonb
    ) $$,
    '23514', null,
    'a confirmed credit for an inactive employee cannot become unresolved'
);
select is(
    (select credit_minutes from public.employee_public_holiday_credits
     where employee_id = '30000000-0000-0000-0000-000000000006'
       and holiday_date = '2027-01-01'),
    60,
    'a rejected clear preserves the inactive employee confirmed decision'
);

select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000002', true);
select is(
    (select count(*) from public.employee_public_holiday_credits
     where holiday_date = '2027-01-01'),
    0::bigint,
    'a manager cannot read another business public holiday credits'
);
select throws_ok(
    $$ select public.save_public_holiday_credit_resolutions(
        '20000000-0000-0000-0000-000000000001', '2027-01-01', '[]'::jsonb
    ) $$,
    '42501', null,
    'a manager cannot resolve holiday credits for another business'
);

reset role;
select throws_ok(
    $$ delete from public.business_calendar_events
       where id = '81000000-0000-0000-0000-000000000001' $$,
    '23503', null,
    'a final public holiday cannot be removed while applicability records remain'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);
select throws_ok(
    $$ select public.delete_business_calendar_event(
        '20000000-0000-0000-0000-000000000001',
        '81000000-0000-0000-0000-000000000001', false
    ) $$,
    '23503', null,
    'ordinary holiday deletion cannot bypass unresolved applicability'
);
select lives_ok(
    $$ select public.delete_business_calendar_event(
        '20000000-0000-0000-0000-000000000001',
        '81000000-0000-0000-0000-000000000001', true
    ) $$,
    'explicit final holiday removal atomically removes its applicability records'
);

reset role;
select is(
    (select count(*) from public.employee_public_holiday_credits
     where business_id = '20000000-0000-0000-0000-000000000001'
       and holiday_date = '2027-01-01'),
    0::bigint,
    'atomic final holiday removal leaves no orphaned applicability records'
);

select * from finish();
rollback;
