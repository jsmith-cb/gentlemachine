import { employeeFullName } from "../services/employeeIdentity";
import { getCoverageGapsForDate } from "../services/coverageService";
import { formatDifferenceMinutes, formatMinutes, timeToMinutes } from "../services/hoursService";
import { getOpenOperatingDays, getOperatingHoursForDate } from "../services/storeHoursService";
import {
    getWeeklyEmployeeSchedulingBalance,
} from "../services/weeklyPlanningService";
import type { EmployeeWeekSummary, PlannerState, Shift, ValidationIssue } from "../types/planning";
import { getShiftBreakMinutes } from "../services/breakPolicyService";

const DAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

function escapeHtml(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;")
        .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function addDays(date: string, days: number): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function dateForWeekday(weekStart: string, weekday: number): string {
    return addDays(weekStart, weekday === 0 ? 6 : weekday - 1);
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
    const operating = getOperatingHoursForDate(state.storeHours, date);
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
    summaries: EmployeeWeekSummary[] = [],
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
    const openDays = getOpenOperatingDays(state.storeHours);
    const weekEnd = addDays(weekStart, 6);
    const weekIssues = issues.filter((issue) =>
        (issue.date !== undefined && issue.date >= weekStart && issue.date <= weekEnd) ||
        issue.weekStart === weekStart ||
        issue.message.includes(`${weekStart}–${weekEnd}`),
    );
    const weekLevelIssues = weekIssues.filter(({ date }) => date === undefined);
    const dayIssueCount = weekIssues.length - weekLevelIssues.length;
    const hasShifts = state.shifts.some(({ date }) => date >= weekStart && date <= weekEnd);
    const weeklyTargetGuidance = summaries
        .filter((summary) => summary.weekStart === weekStart && summary.differenceMinutes !== 0)
        .filter((summary) => state.employees.some((employee) =>
            employee.id === summary.employeeId && employee.status === "active"))
        .filter((summary) => !weekLevelIssues.some((issue) =>
            issue.category === "hours" && issue.employeeId === summary.employeeId &&
            issue.weekStart === weekStart))
        .map((summary) => {
            const employee = state.employees.find(({ id }) => id === summary.employeeId);
            const direction = summary.differenceMinutes < 0 ? "under" : "over";
            return `${employee ? employeeFullName(employee) : summary.employeeId} is ` +
                `${formatMinutes(Math.abs(summary.differenceMinutes))} ${direction} their weekly target ` +
                `(${formatMinutes(summary.contractualContributionMinutes)} contractual / ` +
                `${formatMinutes(summary.targetMinutes)} target; ` +
                `${formatMinutes(summary.scheduledMinutes)} scheduled).`;
        });
    return `<dialog class="weekly-workspace-dialog" id="weekly-workspace-dialog"
        style="--weekly-columns:${openDays.length}"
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
        <div class="weekly-workspace-body">
            <div class="weekly-workspace-main">
                <div class="weekly-workspace-scroll">
                    <div class="weekly-workspace-days" style="--weekly-columns:${openDays.length}">
                        ${openDays.map((weekday) => renderDay(
                            state,
                            dateForWeekday(weekStart, weekday),
                            weekday,
                            dropFeedback,
                            weekIssues.filter((issue) => issue.date === dateForWeekday(weekStart, weekday)),
                        )).join("")}
                    </div>
                </div>
                ${renderRoster(state, weekStart, employeeSearch, selectedEmployeeId)}
            </div>
            ${renderTotals(state, summaries, weekStart)}
            <section class="weekly-guidance" aria-labelledby="weekly-guidance-title">
                <div><p class="section-label">Schedule guidance</p><h3 id="weekly-guidance-title">This week</h3></div>
                ${weekLevelIssues.length || weeklyTargetGuidance.length ? `<div class="weekly-guidance-list">${weekLevelIssues.map((issue) =>
                    `<p class="weekly-guidance-item weekly-guidance-item--${issue.severity}"><strong>${issue.severity === "error" ? "Error" : "Guidance"}</strong><span>${escapeHtml(issue.message)}</span></p>`,
                ).join("")}${weeklyTargetGuidance.map((message) =>
                    `<p class="weekly-guidance-item weekly-guidance-item--warning"><strong>Guidance</strong><span>${escapeHtml(message)}</span></p>`,
                ).join("")}</div>` : dayIssueCount
                    ? `<p class="weekly-guidance-local">${dayIssueCount} day-specific issue${dayIssueCount === 1 ? " is" : "s are"} shown above.</p>`
                    : `<p class="weekly-guidance-clear">No guidance for this week.</p>`}
            </section>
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
    return `<section class="weekly-workspace-day${hasError ? " weekly-workspace-day--error" : ""}" data-week-drop-date="${date}">
        <button type="button" class="weekly-workspace-day-header" data-open-week-day="${date}">
            <span>${DAY_LABELS[weekday]}</span><strong>${shortDate(date)}</strong>
        </button>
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
            const weekEnd = addDays(weekStart, 6);
            const scheduledDays = new Set(state.shifts.filter((shift) =>
                shift.employeeId === employee.id && shift.date >= weekStart && shift.date <= weekEnd,
            ).map(({ date }) => date)).size;
            const status = balance.overMinutes > 0
                ? `${formatMinutes(balance.overMinutes)} over`
                : balance.remainingMinutes === 0
                    ? "Target met"
                    : `${formatMinutes(balance.remainingMinutes)} remaining`;
            const suggestedShift = balance.suggestedShiftMinutes > 0
                ? `Remaining: ${balance.plannedWorkingDays}d / ${formatCompactHours(balance.remainingMinutes)}`
                : `Scheduled: ${scheduledDays}d / ${formatCompactHours(balance.scheduledMinutes)}`;
            const nextDetail = balance.suggestedShiftMinutes > 0
                ? `Next scheduled ${formatMinutes(balance.suggestedShiftMinutes)}`
                : balance.automationUnavailableReason ?? "No automatic shift recommendation";
            const balanceClass = balance.overMinutes > 0
                ? " weekly-roster-balance--over"
                : balance.remainingMinutes > 0
                    ? " weekly-roster-balance--remaining"
                    : " weekly-roster-balance--target";
            const shortfall = balance.projectedShortfallMinutes > 0
                ? ` · ${formatMinutes(balance.projectedShortfallMinutes)} contractual shortfall` : "";
            const detail = `${status}. ${formatMinutes(balance.existingWorkdayCapacityMinutes)} capacity remains ` +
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

function renderTotals(state: PlannerState, summaries: EmployeeWeekSummary[], weekStart: string): string {
    return `<details class="weekly-totals"><summary><span class="weekly-totals-title">Employee shift totals <i aria-hidden="true">⌄</i></span><small>Contractual / target · Scheduled</small></summary>
        <div class="weekly-totals-grid">${state.employees.filter(({ status }) => status === "active").map((employee) => {
            const summary = summaries.find((candidate) => candidate.weekStart === weekStart && candidate.employeeId === employee.id);
            const scheduled = summary?.scheduledMinutes ?? 0;
            const contractual = summary?.contractualContributionMinutes ?? 0;
            const target = summary?.targetMinutes ?? employee.weeklyTargetMinutes;
            const difference = contractual - target;
            return `<div class="weekly-total-row"><strong>${escapeHtml(employeeFullName(employee))}</strong>
                <span>${formatMinutes(contractual)} / ${formatMinutes(target)} · ${formatMinutes(scheduled)} scheduled</span>
                <small class="weekly-total-${difference < 0 ? "under" : difference > 0 ? "over" : "clear"}">${difference === 0 ? "Target satisfied" : formatDifferenceMinutes(difference)}</small></div>`;
        }).join("")}</div>
    </details>`;
}
