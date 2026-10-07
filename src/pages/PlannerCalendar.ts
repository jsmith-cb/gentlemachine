import type {
    PlannerState,
    Shift,
    EmployeeWeekSummary,
    ValidationIssue,
} from "../types/planning";
import { employeeFullName } from "../services/employeeIdentity";
import { vacationEmployeesOnDate } from "../services/vacationService";
import { renderDayPlanningModal } from "./DayPlanningModal";
import {
    getOpenOperatingDays,
    getOperatingHoursForDate,
} from "../services/storeHoursService";
import {formatDifferenceMinutes,formatMinutes,getWeekStartDate} from "../services/hoursService";
import { renderWeeklyWorkspace } from "./WeeklyWorkspace";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function escapeHtml(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;")
        .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export type PlannerEditorMode =
    | {
        type: "add";
        date: string;
    }
    | {
        type: "edit";
        shiftId: string;
    };

export type CalendarSelection =
    | { type: "shift"; id: string }
    | { type: "day"; date: string }
    | { type: "week"; weekStart: string }
    | null;

export type DuplicateDestination =
    | { type: "shift"; sourceId: string }
    | { type: "day"; sourceDate: string }
    | { type: "week"; sourceWeekStart: string }
    | null;

export function renderPlannerCalendar(
    state: PlannerState,
    editorMode: PlannerEditorMode | null,
    scheduleIssues: ValidationIssue[],
    assistantOpen = false,
    generationFeedback: string | null = null,
    weekSummaries: EmployeeWeekSummary[] = [],
    selection: CalendarSelection = null,
    duplicateDestination: DuplicateDestination = null,
    workingChanges: { dirty: boolean; hardErrorCount: number } = { dirty: false, hardErrorCount: 0 },
    selectedWeekStart: string | null = null,
): string {
    const openDays = getOpenOperatingDays(state.storeHours);
    const openRanges = state.storeHours.days.filter((day) => day.isOpen)
        .map((day) => `${day.openTime}–${day.closeTime}`);
    const hoursSummary = new Set(openRanges).size === 1
        ? openRanges[0]
        : "Varies by day";
    const planningPeriodIsEmpty = !state.shifts.some(
        ({ date }) => date.startsWith(
            `${state.selectedYear}-${String(state.selectedMonth).padStart(2, "0")}-`,
        ),
    );

    return `
        <div class="planner-meta">
            <div class="planner-schedule-facts">
                <p class="store-hours">
                    Store hours
                    <strong>${hoursSummary}</strong>
                </p>
            </div>
            <button class="planning-assistant-trigger" type="button"
                data-action="toggle-planning-assistant" aria-controls="planning-assistant-window"
                aria-expanded="${assistantOpen}">
                <strong>Planning assistant</strong>
                <span>${planningPeriodIsEmpty
                    ? "Generate a draft schedule"
                    : `${scheduleIssues.filter(({ severity }) => severity === "error").length} errors · ${scheduleIssues.filter(({ severity }) => severity === "warning").length} warnings`}</span>
            </button>
        </div>

        <div class="calendar-scroll">
            <div class="calendar" style="--calendar-columns:${openDays.length}">
                ${workingChanges.dirty ? renderCalendarWorkingState(workingChanges.hardErrorCount) : ""}
                <div class="calendar-weekdays">
                    ${openDays.map(
                        (day) => `
                            <div class="weekday-label">
                                ${DAY_LABELS[day]}
                            </div>
                        `,
                    ).join("")}
                </div>

                <div class="calendar-grid">
                    ${renderCalendarDays(state, editorMode, scheduleIssues, weekSummaries, selection)}
                </div>
            </div>
        </div>

        ${editorMode ? renderDayPlanningModal(state, getEditorDate(state, editorMode) ?? "") : ""}
        ${selectedWeekStart ? renderWeeklyWorkspace(state, selectedWeekStart) : ""}
        ${duplicateDestination ? renderDuplicateDestination(state, duplicateDestination) : ""}
        ${renderPlanningAssistant(
            scheduleIssues,
            assistantOpen,
            planningPeriodIsEmpty,
            generationFeedback,
        )}
    `;
}

function renderCalendarWorkingState(hardErrorCount: number): string {
    return `<div class="calendar-working-state" role="status">
        <div class="calendar-working-copy">
            <span class="calendar-working-dot" aria-hidden="true"></span>
            <div><strong>Schedule edited</strong><small>${hardErrorCount
                ? `${hardErrorCount} hard error${hardErrorCount === 1 ? "" : "s"} to resolve`
                : "Changes are ready to save"}</small></div>
        </div>
        <div class="calendar-working-actions">
            <button type="button" data-cancel-builder>Discard</button>
            <button type="button" class="calendar-save-button" data-save-builder ${hardErrorCount ? "disabled" : ""}>Save changes</button>
        </div>
    </div>`;
}

function renderPlanningAssistant(
    issues: ValidationIssue[],
    isOpen: boolean,
    planningPeriodIsEmpty: boolean,
    generationFeedback: string | null,
): string {
    const errors = issues.filter(({ severity }) => severity === "error");
    const warnings = issues.filter(({ severity }) => severity === "warning");
    const coverage = issues.filter(({ category }) => category === "coverage");
    const hours = issues.filter(({ category }) => category === "hours");
    const availability = issues.filter(({ category }) => category === "availability");
    const softRules = issues.filter(({ category }) => category === "soft-rule");

    return `
        <aside class="planning-assistant-window" id="planning-assistant-window"
            role="dialog" aria-modal="false" aria-labelledby="planning-assistant-title"
            ${isOpen ? "" : "hidden"}>
            <div class="planning-assistant-header" data-assistant-drag-handle>
                <div>
                    <p class="section-label">Planning assistant</p>
                    <h2 id="planning-assistant-title" tabindex="-1">${planningPeriodIsEmpty
                        ? "Create a draft schedule"
                        : "Schedule guidance"}</h2>
                </div>
                <button type="button" data-action="close-planning-assistant"
                    aria-label="Close Planning assistant">×</button>
            </div>
            <div class="planning-assistant-body">
                ${planningPeriodIsEmpty
                    ? `
                        <div class="planning-assistant-generation">
                            <p>
                                Crew can create a draft for this month from the team's
                                availability, time off, and target hours.
                            </p>
                            ${generationFeedback
                                ? `<p class="planning-assistant-feedback" role="status">${escapeHtml(generationFeedback)}</p>`
                                : ""}
                            <button class="primary-button" type="button" data-action="generate-draft-schedule">
                                Generate draft schedule
                            </button>
                        </div>
                    `
                    : `
                <div class="status-counts">
                    <span class="status-count status-count--error">${errors.length} errors</span>
                    <span class="status-count status-count--warning">${warnings.length} warnings</span>
                </div>

            ${issues.length === 0
                ? `
                    <div class="status-clear">
                        No schedule issues found.
                    </div>
                `
                : `
                    <div class="status-details">
                        <div class="validation-filter-bar">
                            ${renderValidationFilter("all", "All", issues.length, true)}
                            ${renderValidationFilter("error", "Errors", errors.length)}
                            ${renderValidationFilter("warning", "Warnings", warnings.length)}
                            ${renderValidationFilter("coverage", "Coverage", coverage.length)}
                            ${renderValidationFilter("hours", "Hours", hours.length)}
                            ${renderValidationFilter("availability", "Availability", availability.length)}
                            ${renderValidationFilter("soft-rule", "Soft Rules", softRules.length)}
                        </div>

                        <div class="validation-results-heading">
                            <span id="validation-result-count">
                                ${issues.length} issues
                            </span>
                        </div>

                        <div class="status-issues">
                            ${issues.map(renderScheduleIssue).join("")}
                        </div>

                        <p class="coverage-note">
                            Coverage currently checks scheduled shift spans.
                            Break coverage is not yet included.
                        </p>
                    </div>
                `}
                `}
            </div>
        </aside>
    `;
}

function renderValidationFilter(
    value: string,
    label: string,
    count: number,
    active = false,
): string {
    return `
        <button
            class="validation-filter${active ? " validation-filter--active" : ""}"
            data-validation-filter="${value}"
            type="button"
            aria-pressed="${active}"
        >
            ${label}
            <span>${count}</span>
        </button>
    `;
}

function renderScheduleIssue(
    issue: ValidationIssue,
): string {
    return `
        <div
            class="schedule-issue schedule-issue--${issue.severity}"
            data-validation-issue
            data-severity="${issue.severity}"
            data-category="${issue.category}"
        >
            <strong>
                ${issue.severity === "error" ? "Error" : "Warning"}
            </strong>

            <span>
                ${issue.date ? `${formatShortDate(issue.date)} · ` : ""}${issue.message}
            </span>
        </div>
    `;
}

function renderCalendarDays(
    state: PlannerState,
    editorMode: PlannerEditorMode | null,
    scheduleIssues:ValidationIssue[],
    weekSummaries:EmployeeWeekSummary[],
    selection: CalendarSelection,
): string {
    const openDays = getOpenOperatingDays(state.storeHours);
    const daysInMonth = new Date(
        state.selectedYear,
        state.selectedMonth,
        0,
    ).getDate();
    const openDates: number[] = [];

    for (let day = 1; day <= daysInMonth; day += 1) {
        const date = new Date(
            state.selectedYear,
            state.selectedMonth - 1,
            day,
        );
        if (getOperatingHoursForDate(state.storeHours, dateKeyFromLocalDate(date))) {
            openDates.push(day);
        }
    }

    if (openDates.length === 0) return "";
    const monthPrefix = `${state.selectedYear}-${String(state.selectedMonth).padStart(2, "0")}-`;
    const weekStarts = [...new Set(openDates.map((day) => getWeekStartDate(
        `${monthPrefix}${String(day).padStart(2, "0")}`,
    )))].sort();

    return weekStarts.map((weekStart) => {
        const summaries = weekSummaries.filter((summary) => summary.weekStart === weekStart);
        return `
            ${renderCalendarWeekHeader(state, weekStart, summaries, selection)}
            ${openDays.map((weekday) => {
                const date = dateForWeekday(weekStart, weekday);
                if (!date.startsWith(monthPrefix) || !getOperatingHoursForDate(state.storeHours, date)) {
                    return `<div class="calendar-day calendar-day--placeholder" aria-hidden="true"></div>`;
                }
                return renderCalendarDay(state, Number(date.slice(-2)), editorMode,
                    scheduleIssues, selection);
            }).join("")}
        `;
    }).join("");
}

function renderCalendarWeekHeader(
    state: PlannerState,
    weekStart: string,
    summaries: EmployeeWeekSummary[],
    selection: CalendarSelection,
): string {
    const weekEnd = addDays(weekStart, 6);
    const selected = selection?.type === "week" && selection.weekStart === weekStart;
    const balances = summaries.filter(({ differenceMinutes }) => differenceMinutes !== 0);
    return `
        <div class="calendar-week-context${selected ? " calendar-week-context--selected" : ""}">
            <div class="calendar-week-primary">
                <button type="button" class="calendar-week-select" data-open-week="${weekStart}">
                    <span class="calendar-week-kicker">Week</span>
                    <strong>${formatShortDate(weekStart)} – ${formatShortDate(weekEnd)}</strong>
                </button>
                <button type="button" class="calendar-week-open" data-open-week="${weekStart}">Open week</button>
            </div>
            <div class="calendar-week-balances" aria-label="Employee weekly hours">
                ${balances.length === 0 ? `<span class="week-balance-clear">All employees on target</span>` : balances.map((summary) => {
                    const employee = state.employees.find(({ id }) => id === summary.employeeId);
                    const direction = summary.differenceMinutes < 0 ? "under" : "over";
                    return `<button type="button" class="week-balance week-balance--${direction}"
                        data-week-focus="${summary.employeeId}|${summary.weekStart}">
                        <span>${escapeHtml(employee ? employeeFullName(employee) : summary.employeeId)}</span>
                        <strong>${formatMinutes(summary.scheduledMinutes)} / ${formatMinutes(summary.targetMinutes)}</strong>
                        <small>${formatDifferenceMinutes(summary.differenceMinutes)}</small>
                    </button>`;
                }).join("")}
            </div>
            <button type="button" class="calendar-object-menu" data-select-week="${weekStart}" aria-label="Week actions">•••</button>
            ${selected ? `<div class="calendar-context-popover calendar-context-popover--week">
                <span class="calendar-popover-label">Duplicate week</span>
                <button type="button" data-duplicate-week-next="${weekStart}">Next week</button>
                <button type="button" data-duplicate-week-remaining="${weekStart}">All remaining weeks</button>
                <button type="button" data-duplicate-week-choose="${weekStart}">Choose week…</button>
            </div>` : ""}
        </div>`;
}

function dateKeyFromLocalDate(date: Date): string {
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0")].join("-");
}

function renderCalendarDay(
    state: PlannerState,
    day: number,
    editorMode: PlannerEditorMode | null,
    scheduleIssues:ValidationIssue[],
    selection: CalendarSelection,
): string {
    const dateKey = createDateKey(
        state.selectedYear,
        state.selectedMonth,
        day,
    );
    const shifts = state.shifts
        .filter((shift) => shift.date === dateKey)
        .sort((left, right) => left.start.localeCompare(right.start));
    const vacationEmployees = vacationEmployeesOnDate(state.vacations, dateKey)
        .map((employeeId) => state.employees.find((employee) => employee.id === employeeId))
        .filter((employee) => employee !== undefined)
        .sort((a, b) => employeeFullName(a).localeCompare(employeeFullName(b)));
    const selectedClass = getEditorDate(state, editorMode) === dateKey
        ? " calendar-day--selected"
        : "";

    const dayError=scheduleIssues.some(i=>i.severity==="error"&&i.date===dateKey);
    const daySelected = selection?.type === "day" && selection.date === dateKey;
    return `
        <article class="calendar-day${selectedClass}${dayError?" calendar-day--error":""}${daySelected ? " calendar-day--context-selected" : ""}">
            <div class="calendar-day-header">
            <button class="calendar-day-select" data-add-date="${dateKey}" type="button"
                aria-label="Edit schedule for ${formatShortDate(dateKey)}">
                <span class="calendar-day-number">
                    ${day}
                </span>
            </button>
            <button class="day-more-button" data-select-day="${dateKey}" type="button" aria-label="Day actions">•••</button>
            </div>
            ${daySelected ? `<div class="calendar-context-popover calendar-context-popover--day">
                <span class="calendar-popover-label">Duplicate day</span>
                <button type="button" data-duplicate-day-next="${dateKey}">Next day</button>
                <button type="button" data-duplicate-day-week="${dateKey}">Across week</button>
                <button type="button" data-duplicate-day-month="${dateKey}">Remaining ${DAY_LABELS[new Date(`${dateKey}T00:00:00`).getDay()]}s</button>
                <button type="button" data-duplicate-day-choose="${dateKey}">Selected days…</button>
            </div>` : ""}

            <div class="calendar-day-content">
                ${vacationEmployees.map((employee) => `
                    <span class="calendar-vacation" title="${escapeHtml(employeeFullName(employee))} on vacation">
                        ${escapeHtml(employeeFullName(employee))} · Vacation
                    </span>
                `).join("")}
                ${shifts.length === 0 && vacationEmployees.length === 0
                    ? `<span class="no-shifts">No shifts</span>`
                    : shifts.map((shift) => renderShift(state, shift, editorMode, scheduleIssues, selection)).join("")}
            </div>
        </article>
    `;
}

function renderShift(
    state: PlannerState,
    shift: Shift,
    editorMode: PlannerEditorMode | null,
    scheduleIssues:ValidationIssue[],
    selection: CalendarSelection,
): string {
    const employee = state.employees.find(({ id }) => id === shift.employeeId);
    const selectedClass = editorMode?.type === "edit"
        && editorMode.shiftId === shift.id
        ? " calendar-shift--selected"
        : "";
    const error=scheduleIssues.some(i=>i.severity==="error"&&i.date===shift.date&&i.employeeId===shift.employeeId);
    const contextSelected = selection?.type === "shift" && selection.id === shift.id;

    return `<div class="calendar-shift-shell">
        <button
            class="calendar-shift${selectedClass}${error?" calendar-shift--error":""}${contextSelected ? " calendar-shift--context-selected" : ""}"
            data-select-shift="${shift.id}"
            type="button"
        >
            <strong>
                ${employee ? employeeFullName(employee) : shift.employeeId}
            </strong>

            <span>
                ${shift.start}–${shift.end}
            </span>
        </button>
        ${contextSelected ? `<div class="calendar-context-popover calendar-context-popover--shift">
            <span class="calendar-popover-label">${escapeHtml(employee ? employeeFullName(employee) : shift.employeeId)}</span>
            <button type="button" data-copy-shift-next="${shift.id}">Copy next day</button>
            <button type="button" data-duplicate-shift="${shift.id}">Duplicate</button>
            <button type="button" data-copy-shift-choose="${shift.id}">Copy to…</button>
        </div>` : ""}
    </div>
    `;
}

function renderDuplicateDestination(state: PlannerState, destination: Exclude<DuplicateDestination, null>): string {
    const prefix = `${state.selectedYear}-${String(state.selectedMonth).padStart(2, "0")}-`;
    const dates = Array.from({ length: new Date(state.selectedYear, state.selectedMonth, 0).getDate() }, (_, index) =>
        `${prefix}${String(index + 1).padStart(2, "0")}`,
    ).filter((date) => getOperatingHoursForDate(state.storeHours, date));
    const weeks = [...new Set(dates.map(getWeekStartDate))];
    const title = destination.type === "shift" ? "Copy shift" : destination.type === "day" ? "Duplicate day" : "Duplicate week";
    return `<dialog class="crew-dialog duplicate-destination-dialog" data-duplicate-dialog open>
        <form method="dialog" data-duplicate-destination="${destination.type}">
            <div class="crew-dialog-header"><div><p class="section-label">Schedule builder</p><h2>${title}</h2></div>
            <button type="button" data-close-duplicate aria-label="Close">×</button></div>
            <div class="duplicate-destination-content">
                ${destination.type === "week"
                    ? `<label>Destination week<select name="targetWeek">${weeks.filter((week) => week !== destination.sourceWeekStart).map((week) => `<option value="${week}">${formatShortDate(week)} – ${formatShortDate(addDays(week, 6))}</option>`).join("")}</select></label>`
                    : destination.type === "shift"
                        ? `<label>Destination date<input type="date" name="targetDate" min="${prefix}01" max="${prefix}31" required></label>`
                        : `<fieldset><legend>Select destination days</legend>${dates.filter((date) => date !== destination.sourceDate).map((date) => `<label><input type="checkbox" name="targetDate" value="${date}">${formatShortDate(date)}</label>`).join("")}</fieldset>`}
            </div>
            <div class="crew-dialog-actions"><button type="button" class="secondary-button" data-close-duplicate>Cancel</button><button type="submit" class="primary-button">${title}</button></div>
        </form>
    </dialog>`;
}

function dateForWeekday(weekStart: string, weekday: number): string {
    return addDays(weekStart, weekday === 0 ? 6 : weekday - 1);
}

function addDays(date: string, days: number): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function getEditorDate(
    state: PlannerState,
    editorMode: PlannerEditorMode | null,
): string | null {
    if (!editorMode) return null;
    if (editorMode.type === "add") return editorMode.date;
    return state.shifts.find(({ id }) => id === editorMode.shiftId)?.date ?? null;
}

function createDateKey(
    year: number,
    month: number,
    day: number,
): string {
    return [
        year,
        String(month).padStart(2, "0"),
        String(day).padStart(2, "0"),
    ].join("-");
}

function formatShortDate(date: string): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Intl.DateTimeFormat("en", {
        month: "short",
        day: "numeric",
    }).format(new Date(year, month - 1, day));
}
