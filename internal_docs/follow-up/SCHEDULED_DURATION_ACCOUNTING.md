# Scheduled-duration accounting consistency

## Status

Required scheduling-integrity work before shared scheduling logic consolidation or generator recalibration.

## Confirmed policy

Scheduling targets and employee overtime use full scheduled shift duration. Inferred breaks remain available for future break planning or time-clock functionality but must not redefine scheduled-hours totals.

## Known inconsistent paths

The current generator still uses `getPaidShiftMinutes()` for portions of weekly/monthly target allocation, generated-shift extension accounting, and daily capacity. Daily maximum validation also uses inferred-break-adjusted paid minutes.

These paths can disagree with the authoritative scheduled-duration overtime calculation. Employee overtime validation must remain authoritative; it must not be weakened to match those legacy calculations.

## Required future correction

- inventory every scheduling use of inferred paid minutes;
- move target and daily scheduling-limit calculations to full scheduled duration;
- preserve the break helpers independently;
- rerun Greedy and experimental comparisons under identical scheduled-duration semantics;
- consolidate shared contractual-balance logic only after the correction is verified.

The configurable business break policy and its authoritative calculation service now exist, but active scheduling consumers have intentionally not migrated to them. Consolidation must explicitly choose the correct duration measurement for each consumer rather than replacing helpers mechanically.

## Publication dependency

Crew has no schedule publication boundary today. Saved shifts are immediately canonical and employee-visible, and they contain no break allocation or contractual-contribution snapshot. Once scheduling consumers adopt the active business break policy, existing schedules will be reinterpreted when that policy changes.

Future schedule publication must preserve the break allocation and contractual contribution established at publication. That requirement belongs to the publication design; it must not be approximated by snapshotting every ordinary shift save or by adding generalized policy versioning prematurely.
