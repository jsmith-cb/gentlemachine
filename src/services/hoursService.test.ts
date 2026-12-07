import { describe, expect, it } from "vitest";
import { createInitialPlannerState } from "../state/plannerState";
import {
    getAdjustedMonthlyTargetMinutes,
    getAdjustedWeeklyTargetMinutes,
    getEmployeeMonthSummaries,
    getEmployeeWeekSummaries,
    getCalendarWeekStartsForMonth,
    getMonthlyTargetMinutes,
} from "./hoursService";

describe("vacation-adjusted targets", () => {
    it("reduces weekly and monthly targets without changing scheduled hours", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 9;
        const employee = state.employees[0];
        employee.weeklyTargetMinutes = 35 * 60;
        employee.maxDaysPerWeek = 5;
        state.vacations = [{
            id: "vacation-1", employeeId: employee.id,
            startDate: "2026-09-07", endDate: "2026-09-08",
        }];
        state.shifts = [{
            id: "shift-1", employeeId: employee.id,
            date: "2026-09-09", start: "10:30", end: "15:30",
        }];

        const week = getEmployeeWeekSummaries(state).find((summary) =>
            summary.employeeId === employee.id && summary.weekStart === "2026-09-07");
        expect(week?.targetMinutes).toBe(21 * 60);
        expect(week?.scheduledMinutes).toBe(5 * 60);
        expect(week?.differenceMinutes).toBe(-(16 * 60));
        expect(getAdjustedMonthlyTargetMinutes(employee, state.vacations, 2026, 9)).toBe(
            getMonthlyTargetMinutes(employee.weeklyTargetMinutes, 2026, 9) - 14 * 60,
        );
        expect(getEmployeeMonthSummaries(state).find((summary) =>
            summary.employeeId === employee.id)?.scheduledMinutes).toBe(5 * 60);
    });

    it("ignores unavailable days, other employees, and duplicate overlapping periods", () => {
        const state = createInitialPlannerState();
        const employee = state.employees[0];
        employee.weeklyTargetMinutes = 35 * 60;
        employee.maxDaysPerWeek = 5;
        const vacations = [
            { id: "one", employeeId: employee.id, startDate: "2026-09-07", endDate: "2026-09-08" },
            { id: "two", employeeId: employee.id, startDate: "2026-09-08", endDate: "2026-09-08" },
            { id: "other", employeeId: "b", startDate: "2026-09-09", endDate: "2026-09-09" },
            { id: "sunday", employeeId: employee.id, startDate: "2026-09-13", endDate: "2026-09-13" },
        ];
        expect(getAdjustedWeeklyTargetMinutes(employee, vacations, "2026-09-07", "2026-09-12"))
            .toBe(21 * 60);
    });

    it("never reduces a weekly target below zero", () => {
        const state = createInitialPlannerState();
        const employee = state.employees[0];
        employee.weeklyTargetMinutes = 35 * 60;
        employee.maxDaysPerWeek = 5;
        expect(getAdjustedWeeklyTargetMinutes(employee, [{
            id: "full-week", employeeId: employee.id,
            startDate: "2026-09-07", endDate: "2026-09-12",
        }], "2026-09-07", "2026-09-12")).toBe(0);
    });
});

describe("calendar calculation ranges", () => {
    it("enumerates every calendar week intersecting a month independently of operating days", () => {
        expect(getCalendarWeekStartsForMonth(2026, 11)).toEqual([
            "2026-10-26",
            "2026-11-02",
            "2026-11-09",
            "2026-11-16",
            "2026-11-23",
            "2026-11-30",
        ]);
        expect(getCalendarWeekStartsForMonth(2027, 1)).toEqual([
            "2026-12-28",
            "2027-01-04",
            "2027-01-11",
            "2027-01-18",
            "2027-01-25",
        ]);
    });

    it("returns identical boundary-week summaries from either intersecting month", () => {
        const state = createInitialPlannerState([
            { id: "october", employeeId: "a", date: "2026-10-27", start: "10:00", end: "15:00" },
        ]);

        state.selectedYear = 2026;
        state.selectedMonth = 10;
        const octoberSummary = getEmployeeWeekSummaries(state).find(({ employeeId, weekStart }) =>
            employeeId === "a" && weekStart === "2026-10-26");

        state.selectedMonth = 11;
        const novemberSummary = getEmployeeWeekSummaries(state).find(({ employeeId, weekStart }) =>
            employeeId === "a" && weekStart === "2026-10-26");

        expect(novemberSummary).toEqual(octoberSummary);
        expect(novemberSummary?.scheduledMinutes).toBe(5 * 60);
        expect(novemberSummary?.weekEnd).toBe("2026-11-01");
    });

    it("keeps monthly totals month-scoped while weekly totals include Monday through Sunday", () => {
        const shifts = [
            { id: "nov-30", employeeId: "a", date: "2026-11-30", start: "10:00", end: "18:00" },
            { id: "dec-1", employeeId: "a", date: "2026-12-01", start: "10:00", end: "15:00" },
            { id: "dec-2", employeeId: "a", date: "2026-12-02", start: "10:00", end: "15:00" },
            { id: "dec-3", employeeId: "a", date: "2026-12-03", start: "10:00", end: "15:00" },
            { id: "dec-4", employeeId: "a", date: "2026-12-04", start: "10:00", end: "15:00" },
            { id: "dec-5", employeeId: "a", date: "2026-12-05", start: "10:00", end: "15:00" },
            { id: "dec-6", employeeId: "a", date: "2026-12-06", start: "10:00", end: "12:00" },
        ];
        const state = createInitialPlannerState(shifts);

        state.selectedYear = 2026;
        state.selectedMonth = 11;
        expect(getEmployeeMonthSummaries(state).find(({ employeeId }) => employeeId === "a")
            ?.scheduledMinutes).toBe(8 * 60);
        expect(getEmployeeWeekSummaries(state).find(({ employeeId, weekStart }) =>
            employeeId === "a" && weekStart === "2026-11-30")?.scheduledMinutes).toBe(35 * 60);
        expect(getEmployeeWeekSummaries(state).find(({ employeeId, weekStart }) =>
            employeeId === "a" && weekStart === "2026-11-30")?.weekEnd).toBe("2026-12-06");

        state.selectedMonth = 12;
        expect(getEmployeeMonthSummaries(state).find(({ employeeId }) => employeeId === "a")
            ?.scheduledMinutes).toBe(27 * 60);
        expect(getEmployeeWeekSummaries(state).find(({ employeeId, weekStart }) =>
            employeeId === "a" && weekStart === "2026-11-30")?.scheduledMinutes).toBe(35 * 60);
    });
});

describe("contractual contribution summaries", () => {
    it("aggregates each shift contribution independently while retaining scheduled duration", () => {
        const state = createInitialPlannerState([
            { id: "five", employeeId: "a", date: "2026-09-07", start: "10:00", end: "15:00" },
            { id: "six", employeeId: "a", date: "2026-09-07", start: "15:00", end: "21:00" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 9;
        state.breakPolicy = {
            contractualContributionMode: "exclude-breaks",
            rules: [
                { minimumShiftMinutes: 300, breakMinutes: 15 },
                { minimumShiftMinutes: 360, breakMinutes: 30 },
            ],
        };

        const month = getEmployeeMonthSummaries(state).find(({ employeeId }) => employeeId === "a");
        const week = getEmployeeWeekSummaries(state).find(({ employeeId, weekStart }) =>
            employeeId === "a" && weekStart === "2026-09-07");
        expect(month).toMatchObject({
            scheduledMinutes: 11 * 60,
            contractualContributionMinutes: 10 * 60 + 15,
        });
        expect(week).toMatchObject({
            scheduledMinutes: 11 * 60,
            contractualContributionMinutes: 10 * 60 + 15,
        });
    });
});
