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
