import { employeeFullName } from "../services/employeeIdentity";
import { getCoverageGapsForDate } from "../services/coverageService";
import {
    formatMinutes,
    timeToMinutes,
} from "../services/hoursService";
import {
    getCalendarEventsForDate,
    getOperatingHoursForDate,
    getVisibleDatesForWeek,
} from "../services/storeHoursService";
import { weekHolidayResolutionStatus } from "../services/publicHolidayAccountingService";
import {
    getWeeklyEmployeeSchedulingBalance,
} from "../services/weeklyPlanningService";
import type { EmployeeWeekSummary, PlannerState, Shift, ValidationIssue } from "../types/planning";
import {
    getShiftBreakMinutes,
} from "../services/breakPolicyService";
import { getWeeklyBusinessOverview } from "../services/weeklyOverviewService";

const DAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

function escapeHtml(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;")
        .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function addDays(date: string, days: number): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function shortDate(date: string): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Intl.DateTimeFormat("en", { month: "short", day: "numeric" })
        .format(new Date(year, month - 1, day));
}

function formatCompactHours(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return remainder === 0 ? `${hours}hrs` : `${hours}h ${remainder}m`;
}

type MiniShiftLayout = { shift: Shift; lane: number; lanes: number };

function layoutMiniShifts(shifts: Shift[]): MiniShiftLayout[] {
    const sorted = [...shifts].sort((left, right) =>
        left.start.localeCompare(right.start) || left.end.localeCompare(right.end));
    const laneEnds: number[] = [];
    const positioned = sorted.map((shift) => {
        const start = timeToMinutes(shift.start);
        let lane = laneEnds.findIndex((end) => end <= start);
        if (lane === -1) lane = laneEnds.length;
        laneEnds[lane] = timeToMinutes(shift.end);
        return { shift, lane };
    });
    const lanes = Math.max(1, laneEnds.length);
    return positioned.map(({ shift, lane }) => ({ shift, lane, lanes }));
}

function renderMiniTimeline(state: PlannerState, date: string): string {
    const operating = getOperatingHoursForDate(state.storeHours, date, state.operatingExceptions);
    if (!operating) return `<div class="weekly-mini-timeline weekly-mini-timeline--closed">Closed</div>`;
    const opening = timeToMinutes(operating.open);
    const duration = timeToMinutes(operating.close) - opening;
    const gaps = getCoverageGapsForDate(state, date);
    const shifts = state.shifts.filter((shift) => shift.date === date);
    const layout = layoutMiniShifts(shifts);
    const accessibleCoverage = gaps.length === 0
        ? "Fully covered"
        : `Uncovered ${gaps.map(({ start, end }) => `${start} to ${end}`).join(", ")}`;

    return `<div class="weekly-mini-timeline" aria-label="Store hours ${operating.open} to ${operating.close}. ${accessibleCoverage}.">
        <span class="weekly-mini-time weekly-mini-time--open" aria-hidden="true">${operating.open}</span>
        <span class="weekly-mini-time weekly-mini-time--close" aria-hidden="true">${operating.close}</span>
        <div class="weekly-mini-timeline-track" data-week-timeline
            data-opening-minutes="${opening}" data-closing-minutes="${opening + duration}">
            ${gaps.map(({ start, end }) => {
                const top = ((timeToMinutes(start) - opening) / duration) * 100;
                const height = ((timeToMinutes(end) - timeToMinutes(start)) / duration) * 100;
                return `<span class="weekly-mini-gap" style="top:${top}%;height:${height}%" aria-hidden="true"></span>`;
            }).join("")}
            ${layout.map(({ shift, lane, lanes }) => {
                const employee = state.employees.find(({ id }) => id === shift.employeeId);
                const name = employee ? employeeFullName(employee) : shift.employeeId;
                const clippedStart = Math.max(opening, timeToMinutes(shift.start));
                const clippedEnd = Math.min(opening + duration, timeToMinutes(shift.end));
                const top = ((clippedStart - opening) / duration) * 100;
                const height = ((clippedEnd - clippedStart) / duration) * 100;
                const width = 100 / lanes;
                const breakMinutes = getShiftBreakMinutes(shift, state.breakPolicy);
                return `<article class="weekly-mini-shift" data-edit-week-shift="${escapeHtml(shift.id)}"
                    data-edit-week-date="${escapeHtml(date)}"
                    style="top:${top}%;height:${height}%;left:${lane * width}%;width:${width}%"
                    role="button" tabindex="0" aria-label="Adjust shift for ${escapeHtml(name)}, ${escapeHtml(shift.start)} to ${escapeHtml(shift.end)}. Double-click to open Day Planning.">
                    <span class="weekly-mini-resize weekly-mini-resize--start" data-week-resize="start" aria-hidden="true"></span>
                    <div><strong>${escapeHtml(name)}</strong><span class="weekly-mini-shift-time" data-week-shift-time>${escapeHtml(shift.start)}\n${escapeHtml(shift.end)}</span>${breakMinutes > 0 ? `<span class="weekly-mini-shift-break" data-week-shift-break aria-label="Break: ${breakMinutes} minutes"><span aria-hidden="true">☕</span> ${breakMinutes} min</span>` : ""}</div>
                    <button type="button" data-delete-shift="${escapeHtml(shift.id)}"
                        aria-label="Delete shift for ${escapeHtml(name)}">×</button>
                    <span class="weekly-mini-resize weekly-mini-resize--end" data-week-resize="end" aria-hidden="true"></span>
                </article>`;
            }).join("")}
        </div>
    </div>`;
}

export function renderWeeklyWorkspace(
    state: PlannerState,
    weekStart: string,
    _summaries: EmployeeWeekSummary[] = [],
    employeeSearch = "",
    selectedEmployeeId: string | null = null,
    issues: ValidationIssue[] = [],
    dropFeedback: { date: string; message: string; severity: "error" | "success" } | null = null,
    generation: {
        canGenerate: boolean;
        dirty: boolean;
        hardErrorCount: number;
        feedback: string | null;
    } | null = null,
): string {
    const visibleDates = getVisibleDatesForWeek(
        state.storeHours, state.operatingExceptions, state.calendarEvents, weekStart,
    );
    const weekEnd = addDays(weekStart, 6);
    const weekIssues = issues.filter((issue) =>
        (issue.date !== undefined && issue.date >= weekStart && issue.date <= weekEnd) ||
        issue.weekStart === weekStart ||
        issue.message.includes(`${weekStart}–${weekEnd}`),
    );
    const weekLevelIssues = weekIssues.filter(({ date }) => date === undefined);
    const hasShifts = state.shifts.some(({ date }) => date >= weekStart && date <= weekEnd);
    return `<dialog class="weekly-workspace-dialog" id="weekly-workspace-dialog"
        style="--weekly-columns:${visibleDates.length}"
        aria-labelledby="weekly-workspace-title">
        <div class="weekly-workspace-header">
            <div><p class="section-label">Weekly workspace</p>
                <h2 id="weekly-workspace-title">${shortDate(weekStart)} – ${shortDate(weekEnd)}</h2>
                <span>Select a day to open Day Planning.</span></div>
            <div class="weekly-workspace-header-actions">
                ${generation?.canGenerate ? `<button type="button" class="secondary-button" data-generate-week>Generate this week</button>` : ""}
                ${hasShifts && !generation?.dirty ? `<button type="button" class="secondary-button weekly-delete-button" data-delete-week="${weekStart}">Delete week</button>` : ""}
                ${generation?.dirty ? `<button type="button" class="secondary-button" data-cancel-builder>Discard changes</button>
                    <button type="button" class="primary-button" data-save-builder="week" ${generation.hardErrorCount ? "disabled" : ""}>Save week</button>` : ""}
                <button type="button" class="weekly-workspace-close" data-close-weekly-workspace
                    aria-label="Close weekly workspace">×</button>
            </div>
        </div>
        ${generation?.feedback ? `<p class="weekly-generation-feedback" role="status">${escapeHtml(generation.feedback)}</p>` : ""}
        ${weekHolidayResolutionStatus(state, weekStart, weekEnd) === "unresolved" ? `<p class="weekly-generation-feedback" role="status">Automatic generation is unavailable because this week contains a public holiday with unresolved contractual entitlement. Manual scheduling remains available.</p>` : ""}
        <div class="weekly-workspace-body">
            <div class="weekly-workspace-main">
                <div class="weekly-workspace-scroll">
                    <div class="weekly-workspace-days" style="--weekly-columns:${visibleDates.length}">
                        ${visibleDates.map((date) => renderDay(
                            state,
                            date,
                            new Date(`${date}T00:00:00Z`).getUTCDay(),
                            dropFeedback,
                            weekIssues.filter((issue) => issue.date === date),
                        )).join("")}
                    </div>
                </div>
                ${renderRoster(state, weekStart, employeeSearch, selectedEmployeeId)}
            </div>
            ${renderWeeklyOverview(state, weekStart)}
            ${weekLevelIssues.length ? `<section class="weekly-validation" aria-labelledby="weekly-validation-title">
                <h3 id="weekly-validation-title">Weekly validation</h3>
                <div>${weekLevelIssues.map((issue) =>
                    `<p class="weekly-validation-item weekly-validation-item--${issue.severity}" role="${issue.severity === "error" ? "alert" : "status"}"><strong>${issue.severity === "error" ? "Error" : "Warning"}</strong><span>${escapeHtml(issue.message)}</span></p>`,
                ).join("")}</div>
            </section>` : ""}
        </div>
    </dialog>`;
}

function renderDay(
    state: PlannerState,
    date: string,
    weekday: number,
    feedback: { date: string; message: string; severity: "error" | "success" } | null,
    issues: ValidationIssue[],
): string {
    const hasError = issues.some(({ severity }) => severity === "error");
    const events = getCalendarEventsForDate(state.calendarEvents, date);
    const operating = getOperatingHoursForDate(state.storeHours, date, state.operatingExceptions);
    return `<section class="weekly-workspace-day${hasError ? " weekly-workspace-day--error" : ""}" data-week-drop-date="${date}">
        <button type="button" class="weekly-workspace-day-header" data-open-week-day="${date}">
            <span>${DAY_LABELS[weekday]}</span><strong>${shortDate(date)}</strong>
        </button>
        ${events.length ? `<div class="weekly-calendar-events">${events.map((event) => `<span>${escapeHtml(event.name)}</span>`).join("")}</div>` : ""}
        ${operating ? "" : `<p class="weekly-calendar-closed">Closed</p>`}
        ${renderMiniTimeline(state, date)}
        ${issues.length ? `<div class="weekly-day-issues" aria-label="Issues for ${shortDate(date)}">${issues.map((issue) =>
            `<p class="weekly-day-issue weekly-day-issue--${issue.severity}"><strong>${issue.severity === "error" ? "Error" : "Guidance"}</strong><span>${escapeHtml(issue.message)}</span></p>`,
        ).join("")}</div>` : ""}
        <p class="weekly-drop-feedback weekly-drop-feedback--${feedback?.date === date ? feedback.severity : "idle"}"
            data-week-drop-feedback ${feedback?.date === date ? "" : "hidden"}>${feedback?.date === date ? escapeHtml(feedback.message) : ""}</p>
    </section>`;
}

function renderRoster(
    state: PlannerState,
    weekStart: string,
    search: string,
    selectedEmployeeId: string | null,
): string {
    const query = search.trim().toLocaleLowerCase();
    const employees = state.employees.filter(({ status }) => status === "active")
        .sort((left, right) => employeeFullName(left).localeCompare(employeeFullName(right)));
    return `<aside class="weekly-roster" aria-labelledby="weekly-roster-title">
        <div class="weekly-roster-heading"><p class="section-label">Team</p><h3 id="weekly-roster-title">Employees</h3></div>
        <label class="weekly-roster-search"><span class="sr-only">Search employees</span>
            <input type="search" value="${escapeHtml(search)}" placeholder="Search…" data-weekly-roster-search></label>
        <div class="weekly-roster-list">${employees.map((employee) => {
            const name = employeeFullName(employee);
            const balance = getWeeklyEmployeeSchedulingBalance(state, employee.id, weekStart);
            const unresolvedHoliday = !balance.contractualGuidanceAvailable;
            const weekEnd = addDays(weekStart, 6);
            const scheduledDays = new Set(state.shifts.filter((shift) =>
                shift.employeeId === employee.id && shift.date >= weekStart && shift.date <= weekEnd,
            ).map(({ date }) => date)).size;
            const status = unresolvedHoliday
                ? "Holiday entitlement pending"
                : balance.overMinutes > 0
                ? `${formatMinutes(balance.overMinutes)} over`
                : balance.remainingMinutes === 0
                    ? "Target met"
                    : `${formatMinutes(balance.remainingMinutes)} remaining`;
            const suggestedShift = unresolvedHoliday
                ? `Scheduled: ${scheduledDays}d / ${formatCompactHours(balance.scheduledMinutes)}`
                : balance.suggestedShiftMinutes > 0
                ? `Remaining: ${balance.plannedWorkingDays}d / ${formatCompactHours(balance.remainingMinutes)}`
                : `Scheduled: ${scheduledDays}d / ${formatCompactHours(balance.scheduledMinutes)}`;
            const nextDetail = balance.suggestedShiftMinutes > 0
                ? `Next scheduled ${formatMinutes(balance.suggestedShiftMinutes)}`
                : balance.automationUnavailableReason ?? "No automatic shift recommendation";
            const balanceClass = unresolvedHoliday
                ? " weekly-roster-balance--remaining"
                : balance.overMinutes > 0
                ? " weekly-roster-balance--over"
                : balance.remainingMinutes > 0
                    ? " weekly-roster-balance--remaining"
                    : " weekly-roster-balance--target";
            const shortfall = !unresolvedHoliday && balance.projectedShortfallMinutes > 0
                ? ` · ${formatMinutes(balance.projectedShortfallMinutes)} contractual shortfall` : "";
            const detail = unresolvedHoliday
                ? `${status}. Scheduled ${scheduledDays} days / ${formatCompactHours(balance.scheduledMinutes)}.`
                : `${status}. ${formatMinutes(balance.existingWorkdayCapacityMinutes)} capacity remains ` +
                `on ${balance.existingWorkdaysWithCapacity} scheduled days; ` +
                `${formatMinutes(balance.additionalWorkdayCapacityMinutes)} capacity remains on additional days. ` +
                `${balance.remainingWorkableDays} additional workable days; ` +
                `${balance.remainingAllowableWorkdays} additional days allowed. ${nextDetail}.${shortfall}`;
            return `<button type="button" draggable="true" class="weekly-roster-person${selectedEmployeeId === employee.id ? " weekly-roster-person--selected" : ""}"
                data-drag-employee="${escapeHtml(employee.id)}" data-employee-name="${escapeHtml(name.toLocaleLowerCase())}"
                title="${escapeHtml(detail)}" aria-label="${escapeHtml(`${name}. ${detail}`)}"
                ${query && !name.toLocaleLowerCase().includes(query) ? "hidden" : ""}>
                <span class="weekly-roster-person-heading">
                    <strong>${escapeHtml(name)}</strong>
                    <span class="weekly-roster-balance${balanceClass}">${status}</span>
                </span>
                <small class="weekly-roster-suggestion">${escapeHtml(suggestedShift)}</small>
            </button>`;
        }).join("")}</div>
        <p class="weekly-roster-help">Drag an employee onto a day to add a proposed shift.</p>
    </aside>`;
}

function renderWeeklyOverview(state: PlannerState, weekStart: string): string {
    const overview = getWeeklyBusinessOverview(state, weekStart);
    const unresolvedHoliday = overview.contractual.resolutionStatus === "unresolved";
    const contractualPercent = overview.contractual.fulfillmentPercent;
    const coveragePercent = overview.coverage.coveragePercent;
    const scheduled = overview.workforce.scheduledMinutes;
    const staffingPeak = Math.max(1, overview.staffingProfile.peakConcurrentEmployees);
    const workingShare = scheduled === 0 ? 0 : (overview.workforce.workingMinutes / scheduled) * 100;
    const breakShare = scheduled === 0 ? 0 : (overview.workforce.breakMinutes / scheduled) * 100;

    return `<details class="weekly-totals" open><summary><span class="weekly-totals-title">Weekly overview <i aria-hidden="true">⌄</i></span><small>Contracts · Coverage · Workforce</small></summary>
        <div class="weekly-overview">
            <section class="weekly-overview-panel${contractualPercent === 100 ? " weekly-overview-panel--complete" : " weekly-overview-panel--attention"}" aria-labelledby="weekly-overview-contractual-title">
                <h4 id="weekly-overview-contractual-title">Contractual fulfillment</h4>
                <strong class="weekly-overview-primary">${unresolvedHoliday ? "Pending" : contractualPercent === null ? "—" : `${contractualPercent}%`}</strong>
                <span class="weekly-overview-subtitle">${unresolvedHoliday ? "Public holiday entitlement is unresolved" : `${formatMinutes(overview.contractual.contributionMinutes)} / ${formatMinutes(overview.contractual.targetMinutes)}`}</span>
                ${overview.contractual.publicHolidayCreditMinutes > 0
                    ? `<span class="weekly-overview-subtitle">Shifts ${formatMinutes(overview.contractual.shiftContributionMinutes)} · Holiday credit ${formatMinutes(overview.contractual.publicHolidayCreditMinutes)}</span>`
                    : ""}
                <progress value="${unresolvedHoliday ? 0 : contractualPercent ?? 0}" max="100" aria-label="${unresolvedHoliday ? "Contractual fulfillment pending holiday entitlement" : contractualPercent === null ? "No contractual target" : `${contractualPercent}% contractual fulfillment`}"></progress>
                <dl class="weekly-overview-supporting">
                    ${unresolvedHoliday
                        ? `<div><dt>Targets met</dt><dd>Pending</dd></div><div><dt>Shortfall</dt><dd>Pending</dd></div><div><dt>Overtime</dt><dd>Pending</dd></div>`
                        : `<div><dt>Targets met</dt><dd>${overview.contractual.employeesMet} / ${overview.contractual.employeeCount}</dd></div>
                           <div><dt>Shortfall</dt><dd>${formatMinutes(overview.contractual.shortfallMinutes)}</dd></div>
                           <div><dt>Overtime</dt><dd>${formatMinutes(overview.contractual.overtimeMinutes)}</dd></div>`}
                </dl>
            </section>
            <section class="weekly-overview-panel${coveragePercent === 100 ? " weekly-overview-panel--complete" : " weekly-overview-panel--attention"}" aria-labelledby="weekly-overview-coverage-title">
                <h4 id="weekly-overview-coverage-title">Business coverage</h4>
                <strong class="weekly-overview-primary">${coveragePercent === null ? "—" : `${coveragePercent}%`}</strong>
                <span class="weekly-overview-subtitle">${coveragePercent === null ? "No staffing requirement" : "Operating hours covered"}</span>
                <progress value="${coveragePercent ?? 0}" max="100" aria-label="${coveragePercent === null ? "No staffing requirement" : `${coveragePercent}% business coverage`}"></progress>
                <dl class="weekly-overview-supporting">
                    <div><dt>Days covered</dt><dd>${overview.coverage.fullyCoveredDays} / ${overview.coverage.daily.length}</dd></div>
                    <div><dt>Shortfall</dt><dd>${formatMinutes(overview.coverage.shortfallStaffMinutes)}</dd></div>
                    <div><dt>Need attention</dt><dd>${overview.coverage.attentionDays}</dd></div>
                </dl>
            </section>
            <section class="weekly-overview-panel weekly-overview-panel--workforce" aria-labelledby="weekly-overview-workforce-title">
                <h4 id="weekly-overview-workforce-title">Workforce allocation</h4>
                <strong class="weekly-overview-primary">${formatMinutes(overview.workforce.scheduledMinutes)}</strong>
                <span class="weekly-overview-subtitle">Total scheduled</span>
                <div class="weekly-overview-segments" role="img" aria-label="${formatMinutes(overview.workforce.workingMinutes)} planned working and ${formatMinutes(overview.workforce.breakMinutes)} planned breaks">
                    <i style="width:${workingShare}%"></i><b style="width:${breakShare}%"></b>
                </div>
                <dl class="weekly-overview-supporting">
                    <div><dt>Working</dt><dd>${formatMinutes(overview.workforce.workingMinutes)}</dd></div>
                    <div><dt>Breaks</dt><dd>${formatMinutes(overview.workforce.breakMinutes)}</dd></div>
                    <div><dt>Working days</dt><dd>${overview.workforce.workingDays}</dd></div>
                </dl>
            </section>
            <section class="weekly-overview-daily" aria-labelledby="weekly-overview-daily-title">
                <div class="weekly-overview-daily-heading"><h4 id="weekly-overview-daily-title">Daily staffing profile</h4><span>Concurrent employees</span></div>
                <div class="weekly-staffing-profiles" style="--weekly-overview-days:${overview.staffingProfile.daily.length};--weekly-staffing-grid-step:${100 / staffingPeak}%">${overview.staffingProfile.daily.map((day) => {
                    const weekday = new Date(`${day.date}T00:00:00Z`).getUTCDay();
                    return `<div class="weekly-staffing-profile" aria-label="${DAY_LABELS[weekday]} ${shortDate(day.date)}, peak ${day.peakConcurrentEmployees} employees, ${formatMinutes(day.scheduledMinutes)} scheduled">
                        <div class="weekly-staffing-profile-heading"><strong>${DAY_LABELS[weekday].slice(0, 3)}</strong><span>Peak ${day.peakConcurrentEmployees}</span></div>
                        <div class="weekly-staffing-chart" aria-label="Staffing from ${day.open} to ${day.close}">${day.intervals.map((interval) =>
                            `<i class="weekly-staffing-bar${interval.hasShortfall ? " weekly-staffing-bar--shortfall" : ""}"
                                style="height:${(interval.employeeCount / staffingPeak) * 100}%;flex-grow:${interval.durationMinutes}"
                                title="${interval.start}–${interval.end}: ${interval.employeeCount} scheduled; ${interval.requiredStaffingLevel} required"
                                aria-label="${interval.start} to ${interval.end}, ${interval.employeeCount} scheduled employees, ${interval.requiredStaffingLevel} required"></i>`,
                        ).join("")}</div>
                        <div class="weekly-staffing-times"><span>${day.open}</span><span>${day.close}</span></div>
                        <small>Scheduled <strong>${formatMinutes(day.scheduledMinutes)}</strong></small>
                    </div>`;
                }).join("")}</div>
            </section>
        </div>
    </details>`;
}
