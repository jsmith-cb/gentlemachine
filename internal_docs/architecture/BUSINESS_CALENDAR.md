# Business calendar architecture

## Phase 1 model

Business calendar information and effective operating hours are intentionally separate:

- `business_calendar_events` stores any number of informational events for a business and date. Events are classified as public holidays or business events.
- `business_operating_exceptions` stores at most one authoritative operating decision for a business and date: normal hours, closed, or custom hours.

`getOperatingHoursForDate()` resolves the effective hours for a date. Date-specific exceptions take precedence over recurring Store Hours. Scheduling, validation, coverage, Planner rendering, and automatic generation must use that resolver rather than interpreting weekdays independently.

An exceptional closure remains visible in Planner so that managers can see the calendar event, the closure, and any preserved shifts requiring correction. An exceptionally open recurring closed day becomes a schedulable date.

Changing a calendar event or operating exception does not modify existing shifts. Existing shifts that no longer fit effective operating hours remain in the editable schedule and surface blocking validation.

## Public holidays in Phase 1

A public-holiday event does not imply that the business is closed. Operating status is always explicit through the operating exception.

Employee public-holiday entitlement is unresolved in Phase 1. Automatic generation is therefore blocked for a week containing a public-holiday event. Managers may schedule manually within effective operating hours. Phase 1 must not present contractual fulfillment for such a week as authoritative holiday-adjusted accounting.

## Deferred accounting and import

Public holiday import and employee holiday credits are separate later phases. Holiday credit must be explicitly manager-approved, must distinguish confirmed zero credit from unresolved entitlement, and must remain distinct from scheduled duration, planned working duration, shift contractual contribution, vacation, and sickness.

The current application has no publication/finalization boundary. Calendar policy changes are evaluated against editable schedules using the active configuration. Existing shift records are preserved, but no historical operating-hours or holiday-entitlement snapshot exists. A future publication lifecycle must define and preserve the applicable calendar and entitlement state for finalized schedules.
