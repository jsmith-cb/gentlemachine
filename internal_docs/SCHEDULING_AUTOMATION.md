# Scheduling Automation

## Minimum automated shift duration

`minimumAutomatedShiftMinutes` is a business-level automation setting. It defaults to 120 minutes and may be configured from 30 to 480 minutes in 30-minute increments.

The setting applies to:

- shifts created by Generate Planner;
- shift-duration recommendations used when an Employee is dragged into the Weekly Planner.

It does not define whether a canonical schedule is valid. Managers may use Day Planning or direct shift resizing to create a shorter shift, and existing shorter shifts remain valid after the setting changes.

Automation measures the minimum against the shift's full scheduled start-to-end duration. Inferred breaks do not reduce that duration.

## Recommendation behavior

Crew keeps three values distinct:

- the Employee's remaining contractual balance;
- physical scheduling capacity allowed by availability and existing hard constraints;
- automation-eligible contiguous capacity that can support at least the configured minimum.

Crew does not recommend a shift when the remaining contractual balance or every available contiguous interval is shorter than the configured minimum. It leaves the contractual balance visible and explains that the manager can enter exact hours in Day Planning.

Crew does not increase a recommendation beyond the remaining contractual balance merely to reach the configured minimum. It also does not recommend an additional shift after the Employee reaches or exceeds their target. Managers retain control of explicit overtime through manual scheduling.

Employee-level overtime permission never authorizes automation to exceed the vacation-adjusted weekly contractual target. Generate Planner and Weekly Planner recommendations remain target-bounded whether overtime is enabled or disabled for the Employee.

## Generator behavior

Generate Planner uses the same canonical setting. It may extend an already generated shift in normal 30-minute increments, but every new generated shift must meet the configured minimum. If the remaining target or contiguous capacity cannot support the minimum, generation leaves that time unscheduled instead of creating a short shift or introducing overtime.

The setting changes automation eligibility only. It does not change generator priorities, hard validation, persistence transactions, or the standard maximum shift duration.
