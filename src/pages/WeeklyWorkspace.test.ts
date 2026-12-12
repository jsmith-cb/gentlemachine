import { describe, expect, it } from "vitest";
import { createInitialPlannerState } from "../state/plannerState";
import { renderWeeklyWorkspace } from "./WeeklyWorkspace";

describe("Weekly workspace", () => {
    it("renders configured open days and their canonical shifts", () => {
        const state = createInitialPlannerState([
            { id: "one", employeeId: "a", date: "2026-10-05", start: "10:30", end: "15:30" },
            { id: "two", employeeId: "a", date: "2026-10-10", start: "12:00", end: "17:00" },
        ]);

        const html = renderWeeklyWorkspace(state, "2026-10-05");

        expect(html).toContain("Oct 5 – Oct 11");
        expect(html).toContain('data-open-week-day="2026-10-05"');
        expect(html).toContain('data-open-week-day="2026-10-10"');
        expect(html).not.toContain('data-open-week-day="2026-10-11"');
        expect(html).toContain("Employee A");
        expect(html).toContain("10:30\n15:30");
        expect(html).toContain("12:00\n17:00");
        expect(html).toContain("☕</span> 15 min");
        expect(html).toContain('class="weekly-mini-timeline"');
        expect(html).toContain('class="weekly-mini-shift"');
        expect(html).toContain('data-edit-week-shift="one"');
        expect(html).toContain('data-edit-week-date="2026-10-05"');
        expect(html).toContain('data-week-timeline');
        expect(html).toContain('data-opening-minutes="630" data-closing-minutes="1230"');
        expect(html).toContain('aria-label="Adjust shift for Employee A, 10:30 to 15:30. Double-click to open Day Planning."');
        expect(html).toContain('data-week-resize="start"');
        expect(html).toContain('data-week-resize="end"');
        expect(html).toContain('class="weekly-mini-shift-time" data-week-shift-time');
        expect(html).toContain('data-delete-shift="one"');
        expect(html).toContain('data-delete-shift="two"');
        expect(html).toContain('data-drag-employee="a"');
        expect(html).toContain("Remaining:");
        expect(html).not.toContain("new days planned");
        expect(html).not.toContain("Current days");
        expect(html).toContain('data-week-drop-date="2026-10-05"');
        expect(html).toContain("Store hours 10:30 to 20:30");
        expect(html).toContain("Uncovered 15:30 to 20:30");
        expect(html).toContain("Employee shift totals");
        expect(html).toContain('aria-hidden="true">⌄</i>');
        expect(html).toContain("Schedule guidance");
        expect(html).toContain('data-delete-week="2026-10-05"');
    });

    it("does not offer week deletion while schedule changes are unfinished", () => {
        const state = createInitialPlannerState([
            { id: "one", employeeId: "a", date: "2026-10-05", start: "10:30", end: "15:30" },
        ]);
        const html = renderWeeklyWorkspace(
            state, "2026-10-05", [], "", null, [], null,
            { canGenerate: false, dirty: true, hardErrorCount: 0, feedback: null },
        );

        expect(html).not.toContain("data-delete-week");
    });

    it("renders a seventh timeline when Sunday is an operating day", () => {
        const state = createInitialPlannerState([]);
        state.storeHours = {
            ...state.storeHours,
            days: state.storeHours.days.map((day) => day.dayOfWeek === 0
                ? { dayOfWeek: 0, isOpen: true, openTime: "11:00", closeTime: "17:00" }
                : day),
        };

        const html = renderWeeklyWorkspace(state, "2026-10-05");

        expect(html).toContain("--weekly-columns:7");
        expect(html).toContain('data-week-drop-date="2026-10-11"');
        expect(html).toContain("Store hours 11:00 to 17:00");
    });

    it("keeps shift removal available while schedule changes are unfinished", () => {
        const state = createInitialPlannerState([
            { id: "one", employeeId: "a", date: "2026-10-05", start: "10:30", end: "15:30" },
        ]);

        const html = renderWeeklyWorkspace(state, "2026-10-05", [], "", null, [], null, {
            canGenerate: false, dirty: true, hardErrorCount: 0, feedback: null,
        });

        expect(html).toContain('data-delete-shift="one"');
        expect(html).not.toContain('disabled title="Save or cancel the unfinished schedule changes first"');
    });

    it("places dated errors on their day instead of in weekly guidance", () => {
        const state = createInitialPlannerState([]);
        const html = renderWeeklyWorkspace(state, "2026-10-05", [], "", null, [
            {
                severity: "error",
                category: "coverage",
                date: "2026-10-07",
                message: "No store coverage 18:30–20:30.",
            },
            {
                severity: "warning",
                category: "hours",
                weekStart: "2026-10-05",
                message: "A structured week-level condition.",
            },
        ]);

        expect(html).toContain('class="weekly-workspace-day weekly-workspace-day--error" data-week-drop-date="2026-10-07"');
        expect(html).toContain('aria-label="Issues for Oct 7"');
        expect(html).toContain("Store hours 10:30 to 20:30. Uncovered 10:30 to 20:30.");
        expect(html).toContain("No store coverage 18:30–20:30.");
        expect(html.match(/No store coverage 18:30–20:30\./g)).toHaveLength(1);
        expect(html).toContain("A structured week-level condition.");
    });

    it("does not claim the week is clear when its issues are displayed on individual days", () => {
        const state = createInitialPlannerState([]);
        const html = renderWeeklyWorkspace(state, "2026-10-05", [], "", null, [{
            severity: "error",
            category: "coverage",
            date: "2026-10-07",
            message: "No store coverage 18:30–20:30.",
        }]);

        expect(html).toContain("1 day-specific issue is shown above.");
        expect(html).not.toContain("No guidance for this week.");
    });

    it("offers generation for an empty week and keeps generated changes reviewable", () => {
        const state = createInitialPlannerState([]);

        const empty = renderWeeklyWorkspace(
            state, "2026-11-02", [], "", null, [], null,
            { canGenerate: true, dirty: false, hardErrorCount: 0, feedback: null },
        );
        expect(empty).toContain("data-generate-week");
        expect(empty).toContain("Generate this week");

        const draft = renderWeeklyWorkspace(
            state, "2026-11-02", [], "", null, [], null,
            {
                canGenerate: false,
                dirty: true,
                hardErrorCount: 0,
                feedback: "Draft created. Review the week, then save or discard the changes.",
            },
        );
        expect(draft).toContain('data-save-builder="week"');
        expect(draft).toContain("Save week");
        expect(draft).toContain("Discard changes");
        expect(draft).toContain("Draft created. Review the week");
    });

    it("blocks saving a generated week while that week has a hard error", () => {
        const state = createInitialPlannerState([]);
        const html = renderWeeklyWorkspace(
            state, "2026-11-02", [], "", null, [], null,
            { canGenerate: false, dirty: true, hardErrorCount: 1, feedback: null },
        );

        expect(html).toContain('data-save-builder="week" disabled');
    });

    it("names the employees represented by the weekly under-target badge", () => {
        const state = createInitialPlannerState([]);
        const html = renderWeeklyWorkspace(state, "2026-11-02", [
            {
                employeeId: "a", weekStart: "2026-11-02", weekEnd: "2026-11-08",
                scheduledMinutes: 1_800, contractualContributionMinutes: 1_800,
                targetMinutes: 2_100, differenceMinutes: -300,
                daysWorked: 4, partialMonthWeek: false,
            },
            {
                employeeId: "b", weekStart: "2026-11-02", weekEnd: "2026-11-08",
                scheduledMinutes: 900, contractualContributionMinutes: 900,
                targetMinutes: 1_200, differenceMinutes: -300,
                daysWorked: 3, partialMonthWeek: false,
            },
        ]);

        expect(html).toContain("Employee A is 5:00 under their weekly target");
        expect(html).toContain("Employee B is 5:00 under their weekly target");
        expect(html).not.toContain("No guidance for this week.");
    });

    it("shows the derived remaining balance and next suggested block in employee tiles", () => {
        const state = createInitialPlannerState([]);
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 20 * 60, maxDaysPerWeek: 5,
            maximumScheduledMinutesPerDay: 8 * 60,
            availability: { days: [1, 2, 3, 4, 5, 6], earliestStart: "10:30", latestEnd: "20:30" },
        }];

        const html = renderWeeklyWorkspace(state, "2026-11-02");

        expect(html).toContain("20:00 remaining");
        expect(html).toContain("Remaining: 3d / 20hrs");
        expect(html).not.toContain("new days planned");
        expect(html).not.toContain("Current days");
        expect(html).toContain("6 additional workable days; 5 additional days allowed");
    });

    it("shows shortfall-aware suggestions and no capacity instead of inventing overtime", () => {
        const state = createInitialPlannerState([
            { id: "full", employeeId: "a", date: "2026-11-02", start: "10:30", end: "18:30" },
        ]);
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 4 * 60, maxDaysPerWeek: 1,
            maximumScheduledMinutesPerDay: 8 * 60,
            availability: { days: [1], earliestStart: "10:30", latestEnd: "18:30" },
        }];

        const html = renderWeeklyWorkspace(state, "2026-11-02");

        expect(html).toContain("Contractual target reached. Use Day Planning to schedule explicit overtime.");
        expect(html).toContain("Scheduled: 1d / 8hrs");
        expect(html).not.toContain("No suggested shift");
        expect(html).not.toContain("optional overtime");
    });
});
