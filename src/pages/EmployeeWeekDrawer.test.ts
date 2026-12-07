import { describe, expect, it } from "vitest";
import { createInitialPlannerState } from "../state/plannerState";
import { renderEmployeeWeekDrawer } from "./EmployeeWeekDrawer";

describe("Employee week drawer", () => {
    it("shows active employees with accessible weekly target status", () => {
        const state = createInitialPlannerState();
        state.employees.push({
            id: "inactive", employeeNumber: "I-1", firstName: "Past", lastName: "Person",
            status: "inactive", weeklyTargetMinutes: 300, allowOvertime: true, maxDaysPerWeek: 1,
            availability: { days: [1], dayHours: {} }, email: "", telephoneNumber: "",
        });
        const html = renderEmployeeWeekDrawer(state, [{
            employeeId: "a", weekStart: "2026-10-05", weekEnd: "2026-10-11",
            scheduledMinutes: 240, contractualContributionMinutes: 240,
            targetMinutes: 480, differenceMinutes: -240,
            daysWorked: 1, partialMonthWeek: false,
        }], "2026-10-05", true, "", "page");

        expect(html).toContain("Employee A");
        expect(html).toContain("4:00 under target");
        expect(html).toContain("Scheduled");
        expect(html).toContain("Target");
        expect(html).not.toContain("Past Person");
        expect(html).not.toContain("monthly");
    });

    it("applies the current employee search when rendered", () => {
        const state = createInitialPlannerState();
        const html = renderEmployeeWeekDrawer(state, [], "2026-10-05", true,
            "someone else", "workspace");

        expect(html).toContain("data-employee-card");
        expect(html).toContain("hidden");
    });
});
