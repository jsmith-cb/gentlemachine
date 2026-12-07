create function public.is_valid_break_policy(candidate jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
    rule jsonb;
    threshold integer;
    allocated_break integer;
    thresholds integer[] := array[]::integer[];
begin
    if candidate is null
        or jsonb_typeof(candidate) is distinct from 'object'
        or candidate->>'contractualContributionMode' is null
        or candidate->>'contractualContributionMode' not in ('include-breaks', 'exclude-breaks')
        or jsonb_typeof(candidate->'rules') is distinct from 'array' then
        return false;
    end if;

    for rule in select value from jsonb_array_elements(candidate->'rules') loop
        if rule is null
            or jsonb_typeof(rule) is distinct from 'object'
            or jsonb_typeof(rule->'minimumShiftMinutes') is distinct from 'number'
            or jsonb_typeof(rule->'breakMinutes') is distinct from 'number'
            or mod((rule->>'minimumShiftMinutes')::numeric, 1) <> 0
            or mod((rule->>'breakMinutes')::numeric, 1) <> 0 then
            return false;
        end if;

        threshold := ((rule->>'minimumShiftMinutes')::numeric)::integer;
        allocated_break := ((rule->>'breakMinutes')::numeric)::integer;
        if threshold < 1 or threshold > 480
            or allocated_break not in (15, 30, 45, 60, 75, 90, 120)
            or allocated_break >= threshold
            or threshold = any(thresholds) then
            return false;
        end if;
        thresholds := array_append(thresholds, threshold);
    end loop;

    return true;
exception
    when others then return false;
end;
$$;

alter table public.business_settings
add column break_policy jsonb not null default '{
    "contractualContributionMode": "include-breaks",
    "rules": [
        {"minimumShiftMinutes": 300, "breakMinutes": 15},
        {"minimumShiftMinutes": 360, "breakMinutes": 30},
        {"minimumShiftMinutes": 420, "breakMinutes": 45},
        {"minimumShiftMinutes": 480, "breakMinutes": 60}
    ]
}'::jsonb,
add constraint business_settings_break_policy_check
check (public.is_valid_break_policy(break_policy));

comment on column public.business_settings.break_policy is
    'Authoritative business break allocation and contractual-contribution policy. It is not a statutory ruleset.';

comment on function public.is_valid_break_policy(jsonb) is
    'Validates the structural and numeric invariants of canonical Crew break-policy settings.';
