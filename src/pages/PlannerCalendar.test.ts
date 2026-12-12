import { describe, expect, it } from "vitest";
import { createInitialPlannerState } from "../state/plannerState";
import { renderPlannerCalendar } from "./PlannerCalendar";

describe("Planner calendar vacation markers", () => {
    it("shows saved vacation days without changing scheduled shifts", () => {
        const state = createInitialPlannerState(
            [{ id: "shift-1", employeeId: "a", date: "2026-09-29", start: "10:30", end: "15:30" }],
            undefined,
            [{ id: "vacation-1", employeeId: "a", startDate: "2026-09-29", endDate: "2026-10-02" }],
        );
        state.selectedYear = 2026;
        state.selectedMonth = 9;

        const html = renderPlannerCalendar(state, null, []);
        expect(html).toContain("Employee A · Vacation");
        expect(html).toContain("10:30–15:30");
        expect(html).toContain('aria-label="Break: 15 minutes"');
        expect(html).toContain("15m");
        expect(state.shifts).toHaveLength(1);
    });

    it("hides the monthly break indicator when the calculated break is zero", () => {
        const state = createInitialPlannerState([
            { id: "short", employeeId: "a", date: "2026-09-29", start: "10:30", end: "12:30" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 9;

        expect(renderPlannerCalendar(state, null, [])).not.toContain("calendar-shift-break");
    });

    it("shows configured store hours and offers a modeless Planning assistant", () => {
        const state = createInitialPlannerState();
        const html = renderPlannerCalendar(state, null, [], true);

        expect(html).toContain('class="planner-schedule-facts"');
        expect(html).toContain('data-action="toggle-planning-assistant"');
        expect(html).toContain('aria-expanded="true"');
        expect(html).toContain('class="planning-assistant-window"');
        expect(html).toContain('data-assistant-drag-handle');
        expect(html).not.toContain('class="schedule-status"');
    });

    it("opens the day-planning modal alongside the Planning assistant", () => {
        const state = createInitialPlannerState();
        const html = renderPlannerCalendar(state, { type: "add", date: "2026-09-07" }, [], true);

        expect(html).toContain('id="day-planner-dialog"');
        expect(html).toContain('aria-labelledby="day-planner-title"');
        expect(html).toContain('data-day-close');
        expect(html).toContain('Monday, September 7, 2026');
        expect(html).toContain('id="planning-assistant-window"');
        expect(html).not.toContain('id="shift-editor-window"');
    });

    it("distinguishes a staged shift removal from an immediately persisted deletion", () => {
        const state = createInitialPlannerState([
            { id: "existing", employeeId: "a", date: "2026-09-07", start: "10:30", end: "12:30" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 9;

        const staged = renderPlannerCalendar(
            state, null, [], false, [], null, null,
            { dirty: false, hardErrorCount: 0 }, null, null,
            { shiftId: "existing", error: null, staged: true },
        );
        const immediate = renderPlannerCalendar(
            state, null, [], false, [], null, null,
            { dirty: false, hardErrorCount: 0 }, null, null,
            { shiftId: "existing", error: null, staged: false },
        );

        expect(staged).toContain("This shift will be removed from the working schedule. Save the affected week to permanently delete it.");
        expect(immediate).toContain("This shift will be permanently deleted from the schedule.");
    });

    it("shows the approved unsaved corrective-overtime message", () => {
        const state = createInitialPlannerState();
        const feedback = "Changes applied to the working schedule. Resolve the remaining overtime before saving this week.";

        const html = renderPlannerCalendar(
            state, null, [], false, [], null, null,
            { dirty: true, hardErrorCount: 1, feedback },
        );

        expect(html).toContain(feedback);
        expect(html).toContain("Save changes");
        expect(html).toContain("Discard");
    });

    it("keeps Planning Assistant focused on guidance for an empty displayed month", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 9;

        const html = renderPlannerCalendar(state, null, [], true);

        expect(html).toContain("Schedule guidance");
        expect(html).not.toContain('data-action="generate-draft-schedule"');
    });

    it("shows Schedule Guidance instead of generation when the month has a shift", () => {
        const state = createInitialPlannerState([
            { id: "existing", employeeId: "a", date: "2026-09-07", start: "10:30", end: "12:30" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 9;

        const html = renderPlannerCalendar(state, null, [], true);

        expect(html).toContain("Schedule guidance");
        expect(html).not.toContain('data-action="generate-draft-schedule"');
    });

    it("offers weekly generation inside the selected empty weekly workspace", () => {
        const state = createInitialPlannerState();
        const message = "No shifts could be created. Review team availability, time off, and target hours.";

        const html = renderPlannerCalendar(
            state, null, [], true, [], null, null,
            { dirty: false, hardErrorCount: 0 }, "2026-11-02", null, null,
            { employeeSearch: "", selectedEmployeeId: null, dropFeedback: null, generationFeedback: message },
        );

        expect(html).toContain("data-generate-week");
        expect(html).toContain('class="weekly-generation-feedback"');
        expect(html).toContain(message);
    });

    it("places shift, day, and week actions on the selected calendar object", () => {
        const state = createInitialPlannerState([
            { id: "existing", employeeId: "a", date: "2026-09-07", start: "10:30", end: "12:30" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 9;

        const shiftHtml = renderPlannerCalendar(state, null, [], false, [],
            { type: "shift", id: "existing" });
        expect(shiftHtml).not.toContain('data-edit-selected-shift="existing"');
        expect(shiftHtml).toContain('data-edit-shift="existing"');
        expect(shiftHtml).toContain('data-copy-shift-choose="existing"');
        expect(shiftHtml).toContain('data-delete-shift="existing"');
        expect(shiftHtml).toContain('data-add-date="2026-09-07"');
        expect(shiftHtml).not.toContain("+ Shift");

        const dayHtml = renderPlannerCalendar(state, null, [], false, [],
            { type: "day", date: "2026-09-07" });
        expect(dayHtml).toContain('data-duplicate-day-next="2026-09-07"');
        expect(dayHtml).toContain('data-duplicate-day-choose="2026-09-07"');

        const weekHtml = renderPlannerCalendar(state, null, [], false, [],
            { type: "week", weekStart: "2026-09-07" });
        expect(weekHtml).toContain('data-duplicate-week-next="2026-09-07"');
        expect(weekHtml).toContain('data-duplicate-week-remaining="2026-09-07"');
    });

    it("summarizes weekly health without individual employee balances", () => {
        const state = createInitialPlannerState([
            { id: "one", employeeId: "a", date: "2026-09-07", start: "10:30", end: "12:30" },
            { id: "two", employeeId: "a", date: "2026-09-08", start: "10:30", end: "12:30" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 9;
        const html = renderPlannerCalendar(state, null, [], false, [{
            employeeId: "a", weekStart: "2026-09-07", weekEnd: "2026-09-13",
            scheduledMinutes: 240, contractualContributionMinutes: 240,
            targetMinutes: 480, differenceMinutes: -240,
            daysWorked: 2, partialMonthWeek: false,
        }]);

        expect(html).toContain("1 under");
        expect(html).not.toContain('data-week-focus="a|2026-09-07"');
        expect(html).not.toContain("calendar-shift-balance");
    });

    it("does not count inactive employees in the weekly health badge", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 11;
        state.employees = state.employees.map((employee) => employee.id === "a"
            ? { ...employee, status: "inactive" as const }
            : employee);

        const html = renderPlannerCalendar(state, null, [], false, [{
            employeeId: "a", weekStart: "2026-11-02", weekEnd: "2026-11-07",
            scheduledMinutes: 0, contractualContributionMinutes: 0,
            targetMinutes: 2_100, differenceMinutes: -2_100,
            daysWorked: 0, partialMonthWeek: false,
        }]);

        expect(html).not.toContain("1 under");
        expect(html).toContain("On target");
    });

    it("keeps the weekly under-target badge without duplicating guidance in the workspace", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 11;
        const summaries = [
            {
                employeeId: "a", weekStart: "2026-11-02", weekEnd: "2026-11-07",
                scheduledMinutes: 1_800, contractualContributionMinutes: 1_800,
                targetMinutes: 2_100, differenceMinutes: -300,
                daysWorked: 4, partialMonthWeek: false,
            },
            {
                employeeId: "b", weekStart: "2026-11-02", weekEnd: "2026-11-07",
                scheduledMinutes: 900, contractualContributionMinutes: 900,
                targetMinutes: 1_200, differenceMinutes: -300,
                daysWorked: 3, partialMonthWeek: false,
            },
        ];

        const html = renderPlannerCalendar(
            state, null, [], false, summaries, null, null,
            { dirty: false, hardErrorCount: 0 }, "2026-11-02",
        );

        expect(html).toContain("2 under");
        expect(html).not.toContain("Employee A is 5:00 under their weekly target");
        expect(html).not.toContain("Employee B is 5:00 under their weekly target");
        expect(html).toContain('data-drag-employee="a"');
        expect(html).toContain('data-drag-employee="b"');
    });

    it("provides a contextual weekly-workspace entry point", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 10;

        const html = renderPlannerCalendar(state, null, []);

        expect(html).toContain('data-open-week="2026-09-28"');
        expect(html).toContain("Open week");
    });

    it("shows the same complete cross-month week and shifts from either month", () => {
        const state = createInitialPlannerState([
            { id: "november", employeeId: "a", date: "2026-11-30", start: "10:30", end: "18:30" },
            { id: "december", employeeId: "a", date: "2026-12-01", start: "12:00", end: "17:00" },
        ]);

        state.selectedYear = 2026;
        state.selectedMonth = 11;
        const novemberHtml = renderPlannerCalendar(state, null, []);
        expect(novemberHtml).toContain('data-calendar-date="2026-11-30"');
        expect(novemberHtml).toContain('data-calendar-date="2026-12-01"');
        expect(novemberHtml).toContain('data-add-date="2026-12-01"');
        expect(novemberHtml).toContain("12:00–17:00");
        expect(novemberHtml).toContain('class="calendar-day calendar-day--outside-month"');

        state.selectedMonth = 12;
        const decemberHtml = renderPlannerCalendar(state, null, []);
        expect(decemberHtml).toContain('data-calendar-date="2026-11-30"');
        expect(decemberHtml).toContain('data-calendar-date="2026-12-01"');
        expect(decemberHtml).toContain('data-add-date="2026-11-30"');
        expect(decemberHtml).toContain("10:30–18:30");
    });

    it("shows complete weeks across a year boundary", () => {
        const state = createInitialPlannerState([
            { id: "december", employeeId: "a", date: "2026-12-28", start: "10:30", end: "15:30" },
            { id: "january", employeeId: "a", date: "2027-01-01", start: "15:30", end: "20:30" },
        ]);

        state.selectedYear = 2026;
        state.selectedMonth = 12;
        expect(renderPlannerCalendar(state, null, [])).toContain('data-calendar-date="2027-01-01"');

        state.selectedYear = 2027;
        state.selectedMonth = 1;
        expect(renderPlannerCalendar(state, null, [])).toContain('data-calendar-date="2026-12-28"');
    });

    it("derives columns and dates independently when Sunday is open and Monday is closed", () => {
        const state = createInitialPlannerState(
            [{ id: "sunday", employeeId: "a", date: "2026-12-06", start: "10:30", end: "15:30" }],
            undefined,
            undefined,
            { days: [
                { dayOfWeek: 1, isOpen: false },
                { dayOfWeek: 2, isOpen: true, openTime: "10:30", closeTime: "20:30" },
                { dayOfWeek: 3, isOpen: true, openTime: "10:30", closeTime: "20:30" },
                { dayOfWeek: 4, isOpen: true, openTime: "10:30", closeTime: "20:30" },
                { dayOfWeek: 5, isOpen: true, openTime: "10:30", closeTime: "20:30" },
                { dayOfWeek: 6, isOpen: true, openTime: "10:30", closeTime: "20:30" },
                { dayOfWeek: 0, isOpen: true, openTime: "10:30", closeTime: "20:30" },
            ] },
        );
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const html = renderPlannerCalendar(state, null, []);
        expect(html).not.toContain('<div class="weekday-label">\n                                Mon');
        expect(html).toContain('<div class="weekday-label">\n                                Sun');
        expect(html).toContain('data-calendar-date="2026-12-06"');
        expect(html).toContain('data-add-date="2026-12-06"');
        expect(html).toContain("10:30–15:30");
    });

    it("keeps the exact weekly date when opening Day Planner across adjacent weeks", () => {
        const state = createInitialPlannerState([
            { id: "previous-monday", employeeId: "a", date: "2026-10-26", start: "10:30", end: "12:30" },
            { id: "current-monday", employeeId: "a", date: "2026-11-02", start: "14:00", end: "18:00" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const html = renderPlannerCalendar(
            state,
            { type: "edit", shiftId: "current-monday", date: "2026-11-02" },
            [], false, [], null, null,
            { dirty: false, hardErrorCount: 0 }, "2026-11-02",
        );

        expect(html).toContain("Monday, November 2, 2026");
        expect(html).not.toContain("Monday, October 26, 2026");
        expect(html).toContain('data-edit-week-shift="current-monday"');
        expect(html).toContain('data-edit-week-date="2026-11-02"');
    });

    it("allows a partial week with coverage gaps to be saved", () => {
        const state = createInitialPlannerState([
            { id: "partial", employeeId: "a", date: "2026-11-02", start: "12:00", end: "18:00" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const html = renderPlannerCalendar(
            state, null, [{
                severity: "error", category: "coverage", date: "2026-11-02",
                message: "No store coverage 10:30–12:00.",
            }], false, [], null, null,
            { dirty: true, hardErrorCount: 0 }, "2026-11-02",
        );

        expect(html).toContain('data-save-builder="week"');
        expect(html).not.toContain('data-save-builder="week" disabled');
        expect(html).toContain("No store coverage 10:30–12:00.");
    });

    it("still blocks saving a week with an employee boundary violation", () => {
        const state = createInitialPlannerState([
            { id: "invalid", employeeId: "a", date: "2026-11-02", start: "09:00", end: "18:00" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const html = renderPlannerCalendar(
            state, null, [{
                severity: "error", category: "availability", date: "2026-11-02", employeeId: "a",
                message: "Employee A is unavailable at this time.",
            }], false, [], null, null,
            { dirty: true, hardErrorCount: 1 }, "2026-11-02",
        );

        expect(html).toContain('data-save-builder="week" disabled');
    });

    it("keeps an unchanged selected week clean when another week has a draft", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const html = renderPlannerCalendar(
            state, null, [], false, [], null, null,
            { dirty: true, hardErrorCount: 0, selectedWeekDirty: false }, "2026-11-02",
        );
        const weeklyWorkspace = html.match(/<dialog class="weekly-workspace-dialog"[\s\S]*?<\/dialog>/)?.[0] ?? "";

        expect(weeklyWorkspace).toContain('data-generate-week');
        expect(weeklyWorkspace).not.toContain('data-save-builder="week"');
        expect(weeklyWorkspace).not.toContain('data-cancel-builder');
    });

    it("shows weekly save and discard only for a dirty selected week", () => {
        const state = createInitialPlannerState([
            { id: "draft", employeeId: "a", date: "2026-11-03", start: "10:30", end: "15:30" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const html = renderPlannerCalendar(
            state, null, [], false, [], null, null,
            { dirty: true, hardErrorCount: 0, selectedWeekDirty: true }, "2026-11-02",
        );
        const weeklyWorkspace = html.match(/<dialog class="weekly-workspace-dialog"[\s\S]*?<\/dialog>/)?.[0] ?? "";

        expect(weeklyWorkspace).toContain('data-save-builder="week"');
        expect(weeklyWorkspace).toContain('data-cancel-builder');
        expect(weeklyWorkspace).not.toContain('data-delete-week');
    });

    it("allows deleting a clean selected week while another week has a draft", () => {
        const state = createInitialPlannerState([
            { id: "confirmed", employeeId: "a", date: "2026-11-03", start: "10:30", end: "15:30" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const html = renderPlannerCalendar(
            state, null, [], false, [], null, null,
            { dirty: true, hardErrorCount: 0, selectedWeekDirty: false }, "2026-11-02",
        );
        const weeklyWorkspace = html.match(/<dialog class="weekly-workspace-dialog"[\s\S]*?<\/dialog>/)?.[0] ?? "";

        expect(weeklyWorkspace).toContain('data-delete-week');
        expect(weeklyWorkspace).not.toContain('data-save-builder="week"');
    });
});
