# Employee overtime

## Authoritative weekly calculation

Overtime is scheduled time above an Employee's vacation-adjusted weekly contractual target. Crew uses the existing `getAdjustedWeeklyTargetMinutes()` calculation and complete Monday–Sunday scheduling weeks.

- Every shift contributes its full scheduled start-to-end duration.
- Recognized vacation reduces the weekly target through the existing vacation adjustment.
- Sickness blocks scheduling but does not reduce the contractual target.
- Month, year, Store Hours, and visible calendar columns do not change the weekly boundary.

This calculation applies to every Employee, including Employees normally available on only one day. The existing single-day exception applies only to under-target guidance.

## Employee permission

`allowOvertime` defaults to `true` and controls explicit manager scheduling only.

- Enabled: overtime produces a non-blocking warning and may be saved when no other hard error exists.
- Disabled: overtime produces a blocking error and the affected week cannot be saved.

Changing the setting does not alter existing shifts. If disabling overtime exposes an existing conflict, the schedule remains visible for correction.

## Corrective drafts

Managers may reduce existing prohibited overtime incrementally in working drafts. A change that introduces or increases prohibited overtime is rejected. Remaining overtime stays visible, and persistence remains blocked until the affected week is fully corrected.

Day Planning and standalone shift deletion apply a partial correction to the affected week's working schedule without writing it to the repository. The existing week/global Save and Discard controls remain the persistence boundary. Save validates the actual affected-week transaction candidate; errors in unrelated weeks do not block that transaction and unrelated drafts are not persisted.

Each Day Planning edit transition is compared with the immediately preceding accepted working draft. A rejected increase leaves that accepted draft unchanged, so a manager can continue reducing the remaining overtime safely.

## Automation boundary

Overtime permission does not authorize Generate Planner, Weekly Planner recommendations, or generated-shift extensions to introduce overtime. Automation remains bounded by the remaining vacation-adjusted contractual target and the configured minimum automated shift duration.
