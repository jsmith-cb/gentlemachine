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
    getCalendarEventsForDate,
    getOperatingHoursForDate,
    getVisibleDatesForWeek,
    weekContainsUnresolvedPublicHoliday,
} from "../services/storeHoursService";
import { getCalendarWeekStartsForMonth, getWeekStartDate } from "../services/hoursService";
import { renderWeeklyWorkspace } from "./WeeklyWorkspace";
import { renderEmployeeWeekDrawer } from "./EmployeeWeekDrawer";
import { isSchedulePersistenceBlockingIssue } from "../services/validationService";
import { getShiftBreakMinutes } from "../services/breakPolicyService";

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
        date: string;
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
    weekSummaries: EmployeeWeekSummary[] = [],
    selection: CalendarSelection = null,
    duplicateDestination: DuplicateDestination = null,
    workingChanges: { dirty: boolean; hardErrorCount: number; selectedWeekDirty?: boolean; feedback?: string | null } =
        { dirty: false, hardErrorCount: 0 },
    selectedWeekStart: string | null = null,
    employeeDrawer: { open: boolean; weekStart: string; search: string } | null = null,
    pendingDelete: { shiftId: string; error: string | null; staged?: boolean } | null = null,
    weeklyInteraction: {
        employeeSearch: string;
        selectedEmployeeId: string | null;
        dropFeedback: { date: string; message: string; severity: "error" | "success" } | null;
        generationFeedback: string | null;
    } | null = null,
    pendingWeekDelete: { weekStart: string; error: string | null } | null = null,
): string {
    const weekStarts = getCalendarWeekStartsForMonth(state.selectedYear, state.selectedMonth);
    const visibleWeekdays = [...new Set(weekStarts.flatMap((weekStart) =>
        getVisibleDatesForWeek(
            state.storeHours, state.operatingExceptions, state.calendarEvents, weekStart,
        ).map((date) => new Date(`${date}T00:00:00Z`).getUTCDay()),
    ))].sort((left, right) => ((left + 6) % 7) - ((right + 6) % 7));
    const openRanges = state.storeHours.days.filter((day) => day.isOpen)
        .map((day) => `${day.openTime}–${day.closeTime}`);
    const hoursSummary = new Set(openRanges).size === 1
        ? openRanges[0]
        : "Varies by day";
    const selectedWeekEnd = selectedWeekStart ? addDays(selectedWeekStart, 6) : null;
    const selectedWeekHardErrors = selectedWeekStart && selectedWeekEnd
        ? scheduleIssues.filter((issue) => isSchedulePersistenceBlockingIssue(issue) && (
            (issue.date !== undefined && issue.date >= selectedWeekStart && issue.date <= selectedWeekEnd) ||
            issue.weekStart === selectedWeekStart ||
            issue.message.includes(`${selectedWeekStart}–${selectedWeekEnd}`)
        )).length
        : 0;
    const selectedWeekDirty = selectedWeekStart
        ? workingChanges.selectedWeekDirty ?? workingChanges.dirty
        : false;
    return `
        <div class="planner-meta">
            <div class="planner-schedule-facts">
                <p class="store-hours">
                    Store hours
                    <strong>${hoursSummary}</strong>
                </p>
            </div>
            <div class="planner-context-tools">
                <button class="employees-drawer-trigger" type="button" data-toggle-employees
                    aria-expanded="${employeeDrawer?.open ?? false}">Shift totals</button>
                <button class="planning-assistant-trigger" type="button"
                    data-action="toggle-planning-assistant" aria-controls="planning-assistant-window"
                    aria-expanded="${assistantOpen}">
                    <strong>Planning assistant</strong>
                    <span>${scheduleIssues.filter(({ severity }) => severity === "error").length} errors · ${scheduleIssues.filter(({ severity }) => severity === "warning").length} warnings</span>
                </button>
            </div>
        </div>

        <div class="calendar-scroll">
            <div class="calendar" style="--calendar-columns:${visibleWeekdays.length}">
                ${workingChanges.dirty ? renderCalendarWorkingState(
                    workingChanges.hardErrorCount, workingChanges.feedback ?? null,
                ) : ""}
                <div class="calendar-weekdays">
                    ${visibleWeekdays.map(
                        (day) => `
                            <div class="weekday-label">
                                ${DAY_LABELS[day]}
                            </div>
                        `,
                    ).join("")}
                </div>

                <div class="calendar-grid">
                    ${renderCalendarDays(state, editorMode, scheduleIssues, weekSummaries, selection, !workingChanges.dirty)}
                </div>
            </div>
        </div>

        ${editorMode ? renderDayPlanningModal(state, getEditorDate(editorMode) ?? "") : ""}
        ${selectedWeekStart ? renderWeeklyWorkspace(
            state, selectedWeekStart, weekSummaries, weeklyInteraction?.employeeSearch ?? "",
            weeklyInteraction?.selectedEmployeeId ?? null, scheduleIssues,
            weeklyInteraction?.dropFeedback ?? null,
            {
                canGenerate: !selectedWeekDirty && !state.shifts.some(({ date }) =>
                    date >= selectedWeekStart && date <= addDays(selectedWeekStart, 6)) &&
                    !weekContainsUnresolvedPublicHoliday(state.calendarEvents, selectedWeekStart),
                dirty: selectedWeekDirty,
                hardErrorCount: selectedWeekHardErrors,
                feedback: weeklyInteraction?.generationFeedback ?? null,
            },
        ) : ""}
        ${!selectedWeekStart && employeeDrawer ? renderEmployeeWeekDrawer(
            state, weekSummaries, employeeDrawer.weekStart, employeeDrawer.open, employeeDrawer.search, "page",
        ) : ""}
        ${duplicateDestination ? renderDuplicateDestination(state, duplicateDestination) : ""}
        ${pendingDelete ? renderDeleteShiftConfirmation(
            state, pendingDelete.shiftId, pendingDelete.error, pendingDelete.staged ?? false,
        ) : ""}
        ${pendingWeekDelete ? renderDeleteWeekConfirmation(state, pendingWeekDelete.weekStart, pendingWeekDelete.error) : ""}
        ${renderPlanningAssistant(scheduleIssues, assistantOpen)}
    `;
}

function renderCalendarWorkingState(hardErrorCount: number, feedback: string | null): string {
    return `<div class="calendar-working-state" role="status">
        <div class="calendar-working-copy">
            <span class="calendar-working-dot" aria-hidden="true"></span>
            <div><strong>Schedule edited</strong><small>${feedback ? escapeHtml(feedback) : hardErrorCount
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
                    <h2 id="planning-assistant-title" tabindex="-1">Schedule guidance</h2>
                </div>
                <button type="button" data-action="close-planning-assistant"
                    aria-label="Close Planning assistant">×</button>
            </div>
            <div class="planning-assistant-body">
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
    canDeleteShift: boolean,
): string {
    const weekStarts = getCalendarWeekStartsForMonth(state.selectedYear, state.selectedMonth);
    const visibleWeekdays = [...new Set(weekStarts.flatMap((weekStart) =>
        getVisibleDatesForWeek(
            state.storeHours, state.operatingExceptions, state.calendarEvents, weekStart,
        ).map((date) => new Date(`${date}T00:00:00Z`).getUTCDay()),
    ))].sort((left, right) => ((left + 6) % 7) - ((right + 6) % 7));
    if (visibleWeekdays.length === 0) return "";

    return weekStarts.map((weekStart) => {
        const activeEmployeeIds = new Set(state.employees
            .filter(({ status }) => status === "active")
            .map(({ id }) => id));
        const summaries = weekSummaries.filter((summary) =>
            summary.weekStart === weekStart && activeEmployeeIds.has(summary.employeeId));
        return `
            ${renderCalendarWeekHeader(
                weekStart, summaries, selection,
                weekContainsUnresolvedPublicHoliday(state.calendarEvents, weekStart),
            )}
            ${visibleWeekdays.map((weekday) => {
                const date = dateForWeekday(weekStart, weekday);
                const visibleDates = getVisibleDatesForWeek(
                    state.storeHours, state.operatingExceptions, state.calendarEvents, weekStart,
                );
                if (!visibleDates.includes(date)) {
                    return `<div class="calendar-day calendar-day--placeholder" aria-hidden="true"></div>`;
                }
                return renderCalendarDay(state, date, editorMode,
                    scheduleIssues, selection, canDeleteShift);
            }).join("")}
        `;
    }).join("");
}

function renderCalendarWeekHeader(
    weekStart: string,
    summaries: EmployeeWeekSummary[],
    selection: CalendarSelection,
    unresolvedHoliday: boolean,
): string {
    const weekEnd = addDays(weekStart, 6);
    const selected = selection?.type === "week" && selection.weekStart === weekStart;
    const balances = summaries.filter(({ differenceMinutes }) => differenceMinutes !== 0);
    return `
        <div class="calendar-week-context${selected ? " calendar-week-context--selected" : ""}">
            <div class="calendar-week-primary">
                <button type="button" class="calendar-week-select" data-open-week="${weekStart}">
                    <span class="calendar-week-title">
                        <span class="calendar-week-kicker">Week</span>
                        <strong>${formatShortDate(weekStart)} – ${formatShortDate(weekEnd)}</strong>
                    </span>
                    <span class="calendar-week-open">Open week <span aria-hidden="true">→</span></span>
                </button>
            </div>
            <div class="calendar-week-health" aria-label="Weekly employee hours health">
                ${unresolvedHoliday ? `<span class="week-health week-health--under">Holiday entitlement pending</span>` : balances.length === 0 ? `<span class="week-health week-health--clear">On target</span>` : `
                    ${balances.filter(({ differenceMinutes }) => differenceMinutes < 0).length ? `<span class="week-health week-health--under">${balances.filter(({ differenceMinutes }) => differenceMinutes < 0).length} under</span>` : ""}
                    ${balances.filter(({ differenceMinutes }) => differenceMinutes > 0).length ? `<span class="week-health week-health--over">${balances.filter(({ differenceMinutes }) => differenceMinutes > 0).length} over</span>` : ""}
                `}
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

function renderCalendarDay(
    state: PlannerState,
    dateKey: string,
    editorMode: PlannerEditorMode | null,
    scheduleIssues:ValidationIssue[],
    selection: CalendarSelection,
    canDeleteShift: boolean,
): string {
    const day = Number(dateKey.slice(-2));
    const outsideSelectedMonth = !dateKey.startsWith(
        `${state.selectedYear}-${String(state.selectedMonth).padStart(2, "0")}-`,
    );
    const shifts = state.shifts
        .filter((shift) => shift.date === dateKey)
        .sort((left, right) => left.start.localeCompare(right.start));
    const events = getCalendarEventsForDate(state.calendarEvents, dateKey);
    const operating = getOperatingHoursForDate(
        state.storeHours, dateKey, state.operatingExceptions,
    );
    const vacationEmployees = vacationEmployeesOnDate(state.vacations, dateKey)
        .map((employeeId) => state.employees.find((employee) => employee.id === employeeId))
        .filter((employee) => employee !== undefined)
        .sort((a, b) => employeeFullName(a).localeCompare(employeeFullName(b)));
    const selectedClass = getEditorDate(editorMode) === dateKey
        ? " calendar-day--selected"
        : "";

    const dayError=scheduleIssues.some(i=>i.severity==="error"&&i.date===dateKey);
    const daySelected = selection?.type === "day" && selection.date === dateKey;
    return `
        <article class="calendar-day${outsideSelectedMonth ? " calendar-day--outside-month" : ""}${selectedClass}${dayError?" calendar-day--error":""}${daySelected ? " calendar-day--context-selected" : ""}"
            data-calendar-date="${dateKey}">
            <div class="calendar-day-header">
            <button class="calendar-day-select" data-add-date="${dateKey}" type="button"
                aria-label="Edit schedule for ${formatShortDate(dateKey)}">
                <span class="calendar-day-number">
                    ${day}
                </span>
                ${outsideSelectedMonth ? `<span class="calendar-day-month">${formatShortMonth(dateKey)}</span>` : ""}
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
                ${events.map((event) => `<span class="calendar-event calendar-event--${event.classification}">${escapeHtml(event.name)}</span>`).join("")}
                ${operating ? "" : `<span class="calendar-closed">Closed</span>`}
                ${vacationEmployees.map((employee) => `
                    <span class="calendar-vacation" title="${escapeHtml(employeeFullName(employee))} on vacation">
                        ${escapeHtml(employeeFullName(employee))} · Vacation
                    </span>
                `).join("")}
                ${shifts.length === 0 && vacationEmployees.length === 0
                    ? `<span class="no-shifts">No shifts</span>`
                    : shifts.map((shift) => renderShift(state, shift, editorMode, scheduleIssues, selection, canDeleteShift)).join("")}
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
    canDeleteShift: boolean,
): string {
    const employee = state.employees.find(({ id }) => id === shift.employeeId);
    const selectedClass = editorMode?.type === "edit"
        && editorMode.shiftId === shift.id
        ? " calendar-shift--selected"
        : "";
    const error=scheduleIssues.some(i=>i.severity==="error"&&i.date===shift.date&&i.employeeId===shift.employeeId);
    const contextSelected = selection?.type === "shift" && selection.id === shift.id;
    const breakMinutes = getShiftBreakMinutes(shift, state.breakPolicy);

    return `<div class="calendar-shift-shell">
        <button
            class="calendar-shift${selectedClass}${error?" calendar-shift--error":""}${contextSelected ? " calendar-shift--context-selected" : ""}"
            data-select-shift="${shift.id}"
            type="button"
        >
            <span class="calendar-shift-copy">
                <strong>${employee ? employeeFullName(employee) : shift.employeeId}</strong>
                <span>${shift.start}–${shift.end}</span>
            </span>
            ${breakMinutes > 0 ? `<span class="calendar-shift-break" aria-label="Break: ${breakMinutes} minutes"><span aria-hidden="true">☕</span> ${breakMinutes}m</span>` : ""}
        </button>
        ${contextSelected ? `<div class="calendar-context-popover calendar-context-popover--shift">
            <span class="calendar-popover-label">${escapeHtml(employee ? employeeFullName(employee) : shift.employeeId)}</span>
            <button type="button" data-edit-shift="${shift.id}" data-edit-date="${shift.date}">Edit shift</button>
            <button type="button" data-copy-shift-next="${shift.id}">Copy next day</button>
            <button type="button" data-duplicate-shift="${shift.id}">Duplicate</button>
            <button type="button" data-copy-shift-choose="${shift.id}">Copy to…</button>
            <button type="button" class="calendar-popover-danger" data-delete-shift="${shift.id}"
                ${canDeleteShift ? "" : 'disabled title="Save or discard the current schedule changes first."'}>Delete shift</button>
        </div>` : ""}
    </div>
    `;
}

function renderDuplicateDestination(state: PlannerState, destination: Exclude<DuplicateDestination, null>): string {
    const prefix = `${state.selectedYear}-${String(state.selectedMonth).padStart(2, "0")}-`;
    const dates = Array.from({ length: new Date(state.selectedYear, state.selectedMonth, 0).getDate() }, (_, index) =>
        `${prefix}${String(index + 1).padStart(2, "0")}`,
    ).filter((date) => getOperatingHoursForDate(
        state.storeHours, date, state.operatingExceptions,
    ));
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

function renderDeleteShiftConfirmation(
    state: PlannerState,
    shiftId: string,
    error: string | null,
    staged: boolean,
): string {
    const shift = state.shifts.find(({ id }) => id === shiftId);
    if (!shift) return "";
    const employee = state.employees.find(({ id }) => id === shift.employeeId);
    return `<dialog class="crew-dialog delete-shift-dialog" id="delete-shift-dialog"
        aria-labelledby="delete-shift-title">
        <div class="crew-dialog-header"><div><p class="section-label">Schedule</p>
            <h2 id="delete-shift-title">Delete shift?</h2></div>
            <button type="button" data-cancel-delete-shift aria-label="Close">×</button></div>
        <div class="delete-shift-copy">
            <strong>${escapeHtml(employee ? employeeFullName(employee) : shift.employeeId)}</strong>
            <span>${formatShortDate(shift.date)} · ${escapeHtml(shift.start)}–${escapeHtml(shift.end)}</span>
            <p>${staged
                ? "This shift will be removed from the working schedule. Save the affected week to permanently delete it."
                : "This shift will be permanently deleted from the schedule. This can not be undone."}</p>
            ${error ? `<p class="delete-shift-error" role="alert">${escapeHtml(error)}</p>` : ""}
        </div>
        <div class="crew-dialog-actions"><button type="button" class="secondary-button" data-cancel-delete-shift>Cancel</button>
            <button type="button" class="danger-button" data-confirm-delete-shift="${escapeHtml(shift.id)}">Delete shift</button></div>
    </dialog>`;
}

function renderDeleteWeekConfirmation(state: PlannerState, weekStart: string, error: string | null): string {
    const weekEnd = addDays(weekStart, 6);
    const count = state.shifts.filter(({ date }) => date >= weekStart && date <= weekEnd).length;
    if (count === 0) return "";
    return `<dialog class="crew-dialog delete-shift-dialog" id="delete-week-dialog"
        aria-labelledby="delete-week-title">
        <div class="crew-dialog-header"><div><p class="section-label">Schedule</p>
            <h2 id="delete-week-title">Delete this week?</h2></div>
            <button type="button" data-cancel-delete-week aria-label="Close">×</button></div>
        <div class="delete-shift-copy">
            <strong>${formatShortDate(weekStart)} – ${formatShortDate(weekEnd)}</strong>
            <span>${count} shift${count === 1 ? "" : "s"} will be removed</span>
            <p>All shifts in this week will be permanently deleted from the schedule. This can not be undone.</p>
            ${error ? `<p class="delete-shift-error" role="alert">${escapeHtml(error)}</p>` : ""}
        </div>
        <div class="crew-dialog-actions"><button type="button" class="secondary-button" data-cancel-delete-week>Cancel</button>
            <button type="button" class="danger-button" data-confirm-delete-week="${weekStart}">Delete week</button></div>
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
    editorMode: PlannerEditorMode | null,
): string | null {
    if (!editorMode) return null;
    if (editorMode.type === "add") return editorMode.date;
    return editorMode.date;
}

function formatShortDate(date: string): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Intl.DateTimeFormat("en", {
        month: "short",
        day: "numeric",
    }).format(new Date(year, month - 1, day));
}

function formatShortMonth(date: string): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Intl.DateTimeFormat("en", { month: "short" })
        .format(new Date(year, month - 1, day));
}
