-- This branch still owns the typed SoftRuleSettings aggregate. Some local
-- development databases may also contain the later scheduling_rules column.
-- Restore the canonical column additively so switching branches never makes
-- the workspace unreadable or discards the newer settings representation.
alter table public.business_settings
    add column if not exists soft_rules jsonb;

update public.business_settings
set soft_rules = jsonb_build_object('oneWeekendOffPerMonth', false)
where soft_rules is null;

alter table public.business_settings
    alter column soft_rules set not null;

alter table public.business_settings
    drop constraint if exists business_settings_soft_rules_object;

alter table public.business_settings
    add constraint business_settings_soft_rules_object
    check (jsonb_typeof(soft_rules) = 'object');

comment on column public.business_settings.soft_rules is
    'Typed PP_Crew soft scheduling preferences used by the current application branch.';
