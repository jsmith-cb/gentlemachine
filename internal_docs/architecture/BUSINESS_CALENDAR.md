# Business calendar architecture

## Phase 1 model

Business calendar information and effective operating hours are intentionally separate:

- `business_calendar_events` stores any number of informational events for a business and date. Events are classified as public holidays or business events.
- `business_operating_exceptions` stores at most one authoritative operating decision for a business and date: normal hours, closed, or custom hours.

`getOperatingHoursForDate()` resolves the effective hours for a date. Date-specific exceptions take precedence over recurring Store Hours. Scheduling, validation, coverage, Planner rendering, and automatic generation must use that resolver rather than interpreting weekdays independently.

An exceptional closure remains visible in Planner so that managers can see the calendar event, the closure, and any preserved shifts requiring correction. An exceptionally open recurring closed day becomes a schedulable date.

Changing a calendar event or operating exception does not modify existing shifts. Existing shifts that no longer fit effective operating hours remain in the editable schedule and surface blocking validation.

## Public holidays and employee applicability

A public-holiday event does not imply that the business is closed. Operating status is always explicit through the operating exception.

`employee_public_holiday_credits` is the authoritative employee/date applicability and contractual-resolution record:

- no record means the employee is not applicable;
- a record with a null credit is applicable but unresolved;
- zero is an explicit confirmation that no contractual credit is granted;
- a positive value is confirmed contractual credit.

Confirmation metadata exists only for resolved records. Adding a public holiday establishes unresolved applicability for employees active at that time. Creating or reactivating an employee establishes applicability for public holidays on or after the application's local current date. Inactivating an employee removes unresolved applicability while preserving confirmed decisions. Applicability records otherwise persist when the holiday passes; time never resolves a record or converts it to zero.

The application has no authoritative business timezone. Employee lifecycle applicability therefore uses the established application-local date convention. This is an interim limitation to resolve with business timezone and employment-period modelling.

Automatic generation remains unavailable for a week while any active applicable employee is unresolved. Factual scheduled hours and working days remain visible. Employee-specific contractual recommendations are available only for employees whose own applicability is resolved, while business-level contractual fulfillment remains pending until every active applicable employee is resolved.

Holiday credit is added to shift contractual contribution. It does not change scheduled duration, working duration, coverage, availability, daily scheduling boundaries, or the sickness rule. Normal contractual overtime rules apply to the combined contribution.

## Vacation overlap is contractual accounting only

Vacation periods are preserved exactly as entered. A positive public-holiday credit on a vacation date excludes that date from the existing vacation-related contractual target reduction and adds the confirmed credit, preventing a duplicate contractual adjustment. A confirmed zero credit preserves the existing target reduction. An unresolved credit keeps the affected contractual accounting pending.

This behavior says nothing about vacation entitlement consumption. In particular, zero or positive holiday credit does not determine whether a vacation day is consumed. PP_Crew does not yet model business vacation policy, annual employee vacation entitlement, entitlement years, balances, half-days, or consumed vacation days. Those responsibilities belong to a future authoritative vacation-accounting service. Vacation-related contractual target adjustment is centralized so that service can extend or replace it without distributing entitlement assumptions throughout Planner.

## Deferred accounting, employment history, and import

Public holiday import remains a separate later phase. Holiday credit remains distinct from scheduled duration, planned working duration, shift contractual contribution, vacation, and sickness.

Existing development holidays were seeded for employees active when the canonical Phase 2 migration was applied. The current employee model cannot reconstruct historical employment applicability, so this is an explicit development-data assumption rather than verified employment history. Future employment-period management must make historical applicability authoritative.

Vacation entitlement management is an explicit future milestone. It must introduce configurable business vacation policy and employee-specific annual entitlements, and account for public holidays independently of contractual holiday credit.

The current application has no publication/finalization boundary. Calendar policy changes are evaluated against editable schedules using the active configuration. Existing shift records are preserved, but no historical operating-hours or holiday-entitlement snapshot exists. A future publication lifecycle must define and preserve the applicable calendar and entitlement state for finalized schedules.
