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
        expect(html).toContain("10:30–15:30");
        expect(html).toContain("12:00–17:00");
    });
});
