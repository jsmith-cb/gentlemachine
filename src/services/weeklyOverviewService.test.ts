import { describe, expect, it } from "vitest";
import { createInitialPlannerState } from "../state/plannerState";
import { getWeeklyBusinessOverview } from "./weeklyOverviewService";

describe("weekly business overview", () => {
    it("keeps shift contribution and public holiday credit distinct", () => {
        const state = createInitialPlannerState([
            { id: "shift", employeeId: "a", date: "2026-11-02", start: "10:30", end: "12:30" },
        ]);
        state.employees = [{ ...state.employees[0]!, weeklyTargetMinutes: 4 * 60 }];
        state.publicHolidayCredits = [{
            id: "credit", employeeId: "a", date: "2026-11-04", creditMinutes: 2 * 60,
            confirmedAt: "2026-01-01T00:00:00Z", confirmedBy: "manager",
        }];

        const overview = getWeeklyBusinessOverview(state, "2026-11-02");

        expect(overview.contractual).toMatchObject({
            shiftContributionMinutes: 2 * 60,
            publicHolidayCreditMinutes: 2 * 60,
            contributionMinutes: 4 * 60,
            fulfillmentPercent: 100,
            resolutionStatus: "resolved",
        });
        expect(overview.workforce.scheduledMinutes).toBe(2 * 60);
    });

    it("marks business contractual fulfillment pending without hiding factual staffing", () => {
        const state = createInitialPlannerState([
            { id: "shift", employeeId: "a", date: "2026-11-02", start: "10:30", end: "12:30" },
        ]);
        state.publicHolidayCredits = [{
            id: "credit", employeeId: "a", date: "2026-11-04", creditMinutes: null,
        }];

        const overview = getWeeklyBusinessOverview(state, "2026-11-02");

        expect(overview.contractual.resolutionStatus).toBe("unresolved");
        expect(overview.workforce.scheduledMinutes).toBe(2 * 60);
        expect(overview.staffingProfile.peakConcurrentEmployees).toBe(1);
    });

    it("keeps contractual shortfall and overtime separate", () => {
        const state = createInitialPlannerState([
            { id: "long", employeeId: "a", date: "2026-11-02", start: "10:30", end: "18:30" },
        ]);
        const template = state.employees[0]!;
        state.employees = [
            { ...template, id: "a", employeeNumber: "a", weeklyTargetMinutes: 300 },
            { ...template, id: "b", employeeNumber: "b", weeklyTargetMinutes: 300 },
        ];

        const overview = getWeeklyBusinessOverview(state, "2026-11-02");

        expect(overview.contractual).toMatchObject({
            contributionMinutes: 480,
            targetMinutes: 600,
            fulfillmentPercent: 50,
            employeesMet: 1,
            employeeCount: 2,
            shortfallMinutes: 300,
            overtimeMinutes: 180,
        });
    });

    it("uses the active contribution mode and counts an employee-day only once", () => {
        const state = createInitialPlannerState([
            { id: "one", employeeId: "a", date: "2026-11-02", start: "10:30", end: "13:00" },
            { id: "two", employeeId: "a", date: "2026-11-02", start: "13:00", end: "15:30" },
        ]);
        state.employees = [{ ...state.employees[0]!, weeklyTargetMinutes: 285 }];
        state.breakPolicy = { ...state.breakPolicy, contractualContributionMode: "exclude-breaks" };

        const overview = getWeeklyBusinessOverview(state, "2026-11-02");

        expect(overview.contractual.fulfillmentPercent).toBe(100);
        expect(overview.contractual.contributionMinutes).toBe(300);
        expect(overview.workforce).toMatchObject({
            scheduledMinutes: 300,
            breakMinutes: 0,
            workingMinutes: 300,
            workingDays: 1,
        });
    });

    it("handles an empty schedule and zero contractual targets without inventing percentages", () => {
        const state = createInitialPlannerState([]);
        state.employees = [{ ...state.employees[0]!, weeklyTargetMinutes: 0 }];

        const overview = getWeeklyBusinessOverview(state, "2026-11-02");

        expect(overview.contractual.fulfillmentPercent).toBeNull();
        expect(overview.workforce.scheduledMinutes).toBe(0);
        expect(overview.coverage.coveragePercent).toBe(0);
        expect(overview.coverage.attentionDays).toBe(6);
    });

    it("includes all seven configured operating days", () => {
        const state = createInitialPlannerState([]);
        state.storeHours = {
            days: state.storeHours.days.map((day) => day.dayOfWeek === 0
                ? { dayOfWeek: 0, isOpen: true, openTime: "11:00", closeTime: "17:00" }
                : day),
        };

        const overview = getWeeklyBusinessOverview(state, "2026-11-02");

        expect(overview.coverage.daily).toHaveLength(7);
        expect(overview.coverage.daily.map(({ date }) => date)).toContain("2026-11-08");
    });

    it("recalculates from the current working shifts and handles no operating requirements", () => {
        const state = createInitialPlannerState([]);
        state.employees = [{ ...state.employees[0]!, weeklyTargetMinutes: 600 }];

        const empty = getWeeklyBusinessOverview(state, "2026-11-02");
        expect(empty.workforce.scheduledMinutes).toBe(0);
        expect(empty.staffingProfile.peakConcurrentEmployees).toBe(0);
        state.shifts.push({
            id: "draft", employeeId: state.employees[0]!.id,
            date: "2026-11-02", start: "10:30", end: "20:30",
        });
        const drafted = getWeeklyBusinessOverview(state, "2026-11-02");
        expect(drafted.workforce.scheduledMinutes).toBe(600);
        expect(drafted.staffingProfile.peakConcurrentEmployees).toBe(1);

        state.storeHours = {
            days: state.storeHours.days.map((day) => ({ dayOfWeek: day.dayOfWeek, isOpen: false })),
        };
        const withoutRequirements = getWeeklyBusinessOverview(state, "2026-11-02");
        expect(withoutRequirements.coverage.coveragePercent).toBeNull();
        expect(withoutRequirements.coverage.daily).toEqual([]);
    });
});
