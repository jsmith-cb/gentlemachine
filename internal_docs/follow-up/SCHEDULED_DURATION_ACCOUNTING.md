# Scheduled-duration accounting consistency

## Status

Required scheduling-integrity work before shared scheduling logic consolidation or generator recalibration.

## Confirmed policy

Scheduling boundaries use full scheduled shift duration. Contractual targets and employee overtime use contractual contribution from the active business break policy. These measurements remain distinct.

## Current scheduling boundary

Daily scheduling boundaries, availability, coverage, and workday restrictions use full scheduled duration. Weekly and monthly target progress, Weekly Planner recommendations, overtime, and Generate Planner target fulfillment use per-shift contractual contribution.

## Ongoing rule

- keep scheduled duration, planned working duration, and contractual contribution explicit;
- calculate contribution per shift before aggregation;
- audit new consumers instead of replacing duration helpers mechanically;
- compare scheduling strategies only when both engines use the same contractual accounting policy.

## Publication dependency

Crew has no schedule publication boundary today. Saved shifts are immediately canonical and employee-visible, and they contain no break allocation or contractual-contribution snapshot. Once scheduling consumers adopt the active business break policy, existing schedules will be reinterpreted when that policy changes.

Future schedule publication must preserve the break allocation and contractual contribution established at publication. That requirement belongs to the publication design; it must not be approximated by snapshotting every ordinary shift save or by adding generalized policy versioning prematurely.
