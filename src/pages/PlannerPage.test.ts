import { describe, expect, it } from "vitest";
import { createInitialPlannerState } from "../state/plannerState";
import {
    generateDraftForEmptyPlanningWeek,
    planningWeekHasShifts,
} from "./PlannerPage";

describe("Planner weekly generation integration", () => {
    it("adds a November week to working Planner state without changing employees or other weeks", () => {
        const state = createInitialPlannerState([
            { id: "prior", employeeId: "a", date: "2026-10-26", start: "10:30", end: "12:30" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 11;
        const employeesBefore = JSON.stringify(state.employees);

        const result = generateDraftForEmptyPlanningWeek(state, "2026-11-02");

        expect(result.outcome).toBe("generated");
        expect(result.state.shifts).toContain(state.shifts[0]);
        expect(result.state.shifts.filter(({ id }) => id !== "prior").every(({ date }) =>
            date >= "2026-11-02" && date <= "2026-11-08",
        )).toBe(true);
        expect(planningWeekHasShifts(result.state, "2026-11-02")).toBe(true);
        expect(JSON.stringify(result.state.employees)).toBe(employeesBefore);
    });

    it("does not replace or modify a week that already contains a shift", () => {
        const existing = {
            id: "existing",
            employeeId: "a",
            date: "2026-11-04",
            start: "10:30",
            end: "12:30",
        };
        const state = createInitialPlannerState([existing]);
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const result = generateDraftForEmptyPlanningWeek(state, "2026-11-02");

        expect(result).toEqual({ state, outcome: "blocked" });
        expect(result.state.shifts).toEqual([existing]);
    });

    it("does not create state when configuration produces no shifts", () => {
        const state = createInitialPlannerState([], []);
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const result = generateDraftForEmptyPlanningWeek(state, "2026-11-02");

        expect(result).toEqual({ state, outcome: "no-result" });
        expect(result.state.shifts).toEqual([]);
    });

    it("treats a cross-month planning week as one complete generation boundary", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const result = generateDraftForEmptyPlanningWeek(state, "2026-11-30");

        expect(result.outcome).toBe("generated");
        expect(result.state.shifts.some(({ date }) => date.startsWith("2026-11-"))).toBe(true);
        expect(result.state.shifts.some(({ date }) => date.startsWith("2026-12-"))).toBe(true);
        expect(result.state.shifts.every(({ date }) => date >= "2026-11-30" && date <= "2026-12-06"))
            .toBe(true);
    });
});
