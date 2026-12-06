# Scheduled-duration accounting consistency

## Status

Required scheduling-integrity work before shared scheduling logic consolidation or generator recalibration.

## Confirmed policy

Scheduling targets and employee overtime use full scheduled shift duration. Inferred breaks remain available for future break planning or time-clock functionality but must not redefine scheduled-hours totals.

## Current scheduling boundary

Active scheduling targets, daily scheduling boundaries, Weekly Planner recommendations, and Generate Planner now use full scheduled duration. The shared business scheduling policy therefore does not depend on inferred break allocation.

## Required future correction

- keep the break helpers and configurable break calculation service independent;
- audit future scheduling consumers before choosing scheduled duration, planned working duration, or contractual contribution;
- rerun Greedy and experimental comparisons under identical scheduled-duration semantics when generator strategy is next evaluated;
- consolidate shared contractual-balance logic only when doing so preserves these distinct measurements.

The configurable business break policy and its authoritative calculation service now exist, but active scheduling consumers have intentionally not migrated to them. Consolidation must explicitly choose the correct duration measurement for each consumer rather than replacing helpers mechanically.

## Publication dependency

Crew has no schedule publication boundary today. Saved shifts are immediately canonical and employee-visible, and they contain no break allocation or contractual-contribution snapshot. Once scheduling consumers adopt the active business break policy, existing schedules will be reinterpreted when that policy changes.

Future schedule publication must preserve the break allocation and contractual contribution established at publication. That requirement belongs to the publication design; it must not be approximated by snapshotting every ordinary shift save or by adding generalized policy versioning prematurely.
