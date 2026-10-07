-- The current branch writes soft_rules, while a later branch writes
-- scheduling_rules. Keep the preserved later aggregate structurally valid
-- when current-branch tests or provisioning insert Business Settings.
alter table public.business_settings
    alter column scheduling_rules set default jsonb_build_object(
        'minimumGeneratedShiftMinutes', 120,
        'modes', jsonb_build_object(
            'contracted-hours', 'prefer',
            'opening-hours-coverage', 'prefer',
            'one-saturday-off-per-month', 'prefer'
        ),
        'preferredOrder', jsonb_build_array(
            'opening-hours-coverage',
            'contracted-hours',
            'overlapping-shifts',
            'one-saturday-off-per-month',
            'employee-preferred-hours',
            'minimize-fragmentation'
        )
    );
