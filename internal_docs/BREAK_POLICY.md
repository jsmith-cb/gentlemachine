# Break policy

## Ownership

Break policy is business-level configuration owned by Business Settings. It is separate from Soft Rules and employee configuration. Crew does not treat the default policy as a statutory requirement.

The canonical policy contains:

- `contractualContributionMode`: `include-breaks` or `exclude-breaks`;
- `rules`: zero or more threshold/allocation pairs expressed as integer minutes.

The default policy includes breaks in contractual hours and allocates 15 minutes at 5 hours, 30 minutes at 6 hours, 45 minutes at 7 hours, and 60 minutes at 8 hours. Exact thresholds qualify. Rules are non-cumulative; the greatest qualifying threshold applies. An empty rule collection allocates no inferred break.

## Duration terminology

- **Scheduled duration**: the complete interval from scheduled start to end.
- **Allocated break duration**: the break inferred from the active business policy.
- **Planned working duration**: scheduled duration minus allocated break duration.
- **Contractual contribution**: scheduled duration when breaks are included; otherwise planned working duration.

Planned working duration is not actual working time. Actual working time requires future timekeeping capabilities. Crew manages working-time planning and does not determine financial compensation.

## Authoritative calculation

`breakPolicyService` is the pure domain interpreter. It validates policy data and calculates all four duration measurements from a scheduled duration and policy. Evaluation is independent of stored rule order.

Policy constraints are:

- threshold: integer from 1 through 480 minutes;
- allocated break: non-negative integer strictly below its threshold;
- thresholds must be unique;
- contractual contribution mode must be supported.

The Settings calculation preview uses this service directly.

## Persistence

The canonical value is stored in `business_settings.break_policy` as JSONB. The database supplies the approved default to existing and new settings rows and enforces the structural and numeric invariants. Repository writes and hydration validate the same domain shape. A malformed persisted value fails workspace hydration; Crew does not invent a fallback.

Business Settings saves remain aggregate writes and preserve Store Hours, Soft Rules, the business scheduling policy, and break policy together. Existing RLS keeps the value within the authorized business tenant.

## Contractual accounting integration

Contractual progress is calculated per shift and then aggregated. Weekly and monthly balances, target guidance, overtime validation, Weekly Planner recommendations, projected shortfalls, and Generate Planner target fulfillment use contractual contribution. Include-breaks mode therefore credits the full scheduled duration, while exclude-breaks mode credits planned working duration.

Scheduling boundaries remain separate. Daily minimums and maximums, availability, coverage, and workday restrictions use full scheduled duration. Candidate evaluation searches permitted scheduled durations and evaluates their actual contribution so break-threshold discontinuities cannot introduce automatic contractual overtime.

## Historical integrity limitation

Crew currently has no draft/publish lifecycle. Saved shifts become canonical and employee-visible immediately, and shifts do not store a break-policy snapshot. Therefore existing schedules are interpreted using the active business policy once consumers migrate to the authoritative service.

A future schedule publication feature must preserve the break allocation and contractual contribution established at publication. Publication must introduce an explicit snapshot boundary; ordinary shift saves must not be treated as publication.
