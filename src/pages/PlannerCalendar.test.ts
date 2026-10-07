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
        expect(state.shifts).toHaveLength(1);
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

    it("offers draft generation for an empty displayed month", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 9;

        const html = renderPlannerCalendar(state, null, [], true);

        expect(html).toContain("Create a draft schedule");
        expect(html).toContain('data-action="generate-draft-schedule"');
        expect(html).not.toContain("Schedule guidance");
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

    it("shows scoped no-result feedback in the generation surface", () => {
        const state = createInitialPlannerState();
        const message = "No shifts could be created. Review team availability, time off, and target hours.";

        const html = renderPlannerCalendar(state, null, [], true, message);

        expect(html).toContain('class="planning-assistant-feedback"');
        expect(html).toContain(message);
    });

    it("places shift, day, and week actions on the selected calendar object", () => {
        const state = createInitialPlannerState([
            { id: "existing", employeeId: "a", date: "2026-09-07", start: "10:30", end: "12:30" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 9;

        const shiftHtml = renderPlannerCalendar(state, null, [], false, null, [],
            { type: "shift", id: "existing" });
        expect(shiftHtml).not.toContain('data-edit-selected-shift="existing"');
        expect(shiftHtml).toContain('data-copy-shift-choose="existing"');
        expect(shiftHtml).toContain('data-add-date="2026-09-07"');
        expect(shiftHtml).not.toContain("+ Shift");

        const dayHtml = renderPlannerCalendar(state, null, [], false, null, [],
            { type: "day", date: "2026-09-07" });
        expect(dayHtml).toContain('data-duplicate-day-next="2026-09-07"');
        expect(dayHtml).toContain('data-duplicate-day-choose="2026-09-07"');

        const weekHtml = renderPlannerCalendar(state, null, [], false, null, [],
            { type: "week", weekStart: "2026-09-07" });
        expect(weekHtml).toContain('data-duplicate-week-next="2026-09-07"');
        expect(weekHtml).toContain('data-duplicate-week-remaining="2026-09-07"');
    });

    it("shows an employee-week balance once instead of repeating it on shifts", () => {
        const state = createInitialPlannerState([
            { id: "one", employeeId: "a", date: "2026-09-07", start: "10:30", end: "12:30" },
            { id: "two", employeeId: "a", date: "2026-09-08", start: "10:30", end: "12:30" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 9;
        const html = renderPlannerCalendar(state, null, [], false, null, [{
            employeeId: "a", weekStart: "2026-09-07", weekEnd: "2026-09-13",
            scheduledMinutes: 240, targetMinutes: 480, differenceMinutes: -240,
            daysWorked: 2, partialMonthWeek: false,
        }]);

        expect(html.match(/data-week-focus="a\|2026-09-07"/g)).toHaveLength(1);
        expect(html).not.toContain("calendar-shift-balance");
    });

    it("provides a contextual weekly-workspace entry point", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 10;

        const html = renderPlannerCalendar(state, null, []);

        expect(html).toContain('data-open-week="2026-09-28"');
        expect(html).toContain("Open week");
    });
});
