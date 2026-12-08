# Business scheduling policy

## Daily scheduling boundaries

Crew stores one authoritative business scheduling policy:

- `minimumScheduledMinutesPerDay`, defaulting to 120 minutes;
- `maximumScheduledMinutesPerDay`, defaulting to 480 minutes.

Each value may be configured from 30 to 480 minutes in 30-minute increments. The minimum must not exceed the maximum. These boundaries use full scheduled start-to-end duration; inferred breaks do not reduce scheduled duration.

The policy applies to the combined shifts assigned to an Employee on a worked day. A day with no shift is unaffected. Two one-hour shifts satisfy a two-hour daily minimum, while combined shifts exceeding the effective daily maximum are invalid.

Managers configure these values in **Settings → Daily scheduling boundaries**. The same minimum and maximum govern manual planning, Weekly Planner recommendations, and Generate Planner. They are scheduling-validity boundaries rather than automation preferences.

## Employee maximum

An Employee without an explicit maximum inherits the business maximum. In **Team**, a manager may assign a more restrictive Employee maximum. That explicit maximum must remain between the business minimum and maximum, inclusive.

Crew prevents the manager from saving either a business boundary or an Employee maximum that would make the configurations incompatible. It identifies the conflicting Employee and never silently changes configuration owned by the other area.

## Manual planning and working drafts

Manual planning uses the same policy. Individual edits may temporarily produce an invalid working draft so a manager can construct or correct a schedule incrementally. For example, the first of two one-hour shifts may temporarily leave a worked day below a two-hour minimum. The remaining validation error stays visible and the affected week cannot be saved until the complete transaction satisfies the policy.

The daily maximum is enforced immediately when a proposed edit would increase the scheduled total beyond the effective maximum. Existing invalid work may still be reduced incrementally.

## Weekly recommendations

Weekly Planner recommendations consume the same business policy. A new worked day must be capable of reaching the business minimum. Once an Employee already works that day and the combined daily minimum is satisfied, Crew may recommend an additional contiguous block in the normal 30-minute scheduling increment, subject to the effective daily maximum and all other scheduling constraints.

Recommendations remain bounded by the Employee's remaining vacation-adjusted contractual target, measured using per-shift contractual contribution from the active break policy. Candidate scheduled durations are evaluated through that policy and do not automatically introduce contractual overtime. The manager retains control of explicit overtime where the existing overtime policy permits it.

## Generate Planner

Generate Planner consumes the business minimum and the Employee's effective daily maximum as scheduled-duration boundaries. New generated worked days must meet the business minimum. Existing generated shifts may be extended in normal 30-minute increments while remaining within availability, the effective daily maximum, and contractual target. Target progress and before/after extension contribution use the active break policy. This accounting integration does not recalibrate the generator's broader strategy.

After constructing baseline coverage, contractual target fulfillment extends existing generated shifts before creating another worked day. New target-fulfillment shifts prefer non-protected weekend dates, then the eligible dates with the lowest existing contractual contribution, the strongest preferred-hours fit, and finally chronological order. A protected weekend remains a soft preference: contractual fulfillment may use it when the target cannot otherwise be satisfied in that scheduling week.

## Historical schedules

Editable current and future schedules are validated against the business policy currently saved in Settings. Changing that policy does not modify, delete, or newly invalidate historical shifts.

Crew currently has no schedule publication or finalization boundary. Defining which policy version governs a future finalized schedule remains publication-lifecycle work and is not implemented by this revision.
