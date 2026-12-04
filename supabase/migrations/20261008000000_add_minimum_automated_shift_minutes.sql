alter table public.business_settings
add column minimum_automated_shift_minutes integer not null default 120,
add constraint business_settings_minimum_automated_shift_minutes_check check (
    minimum_automated_shift_minutes between 30 and 480
    and minimum_automated_shift_minutes % 30 = 0
);

comment on column public.business_settings.minimum_automated_shift_minutes is
    'Minimum full scheduled duration for generated and automatically recommended shifts. Manual shifts may be shorter.';
