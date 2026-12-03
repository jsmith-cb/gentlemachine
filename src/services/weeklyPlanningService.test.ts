import { describe, expect, it } from "vitest";
import { createInitialPlannerState } from "../state/plannerState";
import {
    estimateWeeklyCapacityPlan,
    getWeeklyEmployeeSchedulingBalance,
    proposeEmployeeShiftForDay,
} from "./weeklyPlanningService";

describe("weekly employee drag-to-create", () => {
    it("uses the smallest feasible day count and a rounded average block", () => {
        const state = createInitialPlannerState();
        state.employees = [{
            ...state.employees[0]!,
            weeklyTargetMinutes: 20 * 60,
            maxDaysPerWeek: 5,
            maximumPaidMinutesPerDay: 8 * 60,
            availability: {
                days: [1, 2, 3, 4, 5, 6], earliestStart: "10:30", latestEnd: "20:30",
            },
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");

        expect(balance).toMatchObject({
            remainingMinutes: 20 * 60,
            plannedWorkingDays: 3,
            suggestedShiftMinutes: 6 * 60 + 30,
        });
    });

    it("recalculates the rounded block without drifting from the weekly target", () => {
        const state = createInitialPlannerState();
        state.employees = [{
            ...state.employees[0]!,
            weeklyTargetMinutes: 20 * 60,
            maxDaysPerWeek: 5,
            maximumPaidMinutesPerDay: 8 * 60,
            availability: {
                days: [1, 2, 3, 4, 5, 6], earliestStart: "10:30", latestEnd: "20:30",
            },
        }];

        for (const [index, date] of ["2026-10-12", "2026-10-13", "2026-10-14"].entries()) {
            const proposal = proposeEmployeeShiftForDay(state, "a", date, () => `shift-${index}`);
            expect(proposal.valid).toBe(true);
            if (proposal.valid) state.shifts.push(proposal.shift);
        }

        expect(state.shifts.map(({ start, end }) => `${start}–${end}`)).toEqual([
            "10:30–17:00",
            "10:30–17:00",
            "10:30–17:30",
        ]);
        expect(getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12")).toMatchObject({
            scheduledMinutes: 20 * 60,
            remainingMinutes: 0,
            suggestedShiftMinutes: 0,
        });
    });

    it("rejects vacation and days outside employee availability", () => {
        const state = createInitialPlannerState();
        state.vacations = [{ id: "v", employeeId: "a", startDate: "2026-10-12", endDate: "2026-10-12" }];

        const result = proposeEmployeeShiftForDay(state, "a", "2026-10-12", () => "new");

        expect(result).toMatchObject({ valid: false, message: "This employee is not available on this day." });
    });

    it("ranks days by capacity without choosing the manager's destination", () => {
        const state = createInitialPlannerState();
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 15 * 60, maxDaysPerWeek: 4,
            maximumPaidMinutesPerDay: 8 * 60,
            availability: { days: [1, 2, 3, 4], earliestStart: "10:30", latestEnd: "20:30" },
        }];
        const closingTimes = new Map([[1, "14:30"], [2, "18:30"], [3, "13:30"], [4, "18:30"]]);
        state.storeHours = {
            ...state.storeHours,
            days: state.storeHours.days.map((day) => closingTimes.has(day.dayOfWeek)
                ? { dayOfWeek: day.dayOfWeek, isOpen: true as const, openTime: "10:30", closeTime: closingTimes.get(day.dayOfWeek)! }
                : { dayOfWeek: day.dayOfWeek, isOpen: false as const }),
        };

        const before = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");
        expect(before).toMatchObject({
            remainingMinutes: 15 * 60,
            plannedWorkingDays: 2,
            suggestedShiftMinutes: 7 * 60 + 30,
        });

        const result = proposeEmployeeShiftForDay(state, "a", "2026-10-12", () => "new");
        expect(result).toEqual({
            valid: true,
            shift: { id: "new", employeeId: "a", date: "2026-10-12", start: "10:30", end: "14:30" },
        });
        if (!result.valid) return;
        state.shifts = [result.shift];
        const after = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");
        expect(after).toMatchObject({
            remainingMinutes: 11 * 60,
            plannedWorkingDays: 2,
            suggestedShiftMinutes: 5 * 60 + 30,
        });
    });

    it("exposes capacity shortfall instead of pretending the target is feasible", () => {
        const state = createInitialPlannerState();
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 16 * 60, maxDaysPerWeek: 2,
            availability: { days: [1, 2], earliestStart: "10:30", latestEnd: "14:30" },
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");

        expect(balance).toMatchObject({
            remainingWorkableDays: 2,
            plannedWorkingDays: 2,
            availableCapacityMinutes: 8 * 60,
            suggestedShiftMinutes: 4 * 60,
            projectedShortfallMinutes: 8 * 60,
        });
    });

    it("counts unused capacity on existing workdays when no additional workdays are allowed", () => {
        const state = createInitialPlannerState([
            { id: "mon", employeeId: "a", date: "2026-10-12", start: "10:30", end: "16:30" },
            { id: "tue", employeeId: "a", date: "2026-10-13", start: "10:30", end: "16:30" },
            { id: "wed", employeeId: "a", date: "2026-10-14", start: "10:30", end: "16:30" },
        ]);
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 20 * 60, maxDaysPerWeek: 3,
            maximumPaidMinutesPerDay: 8 * 60,
            availability: { days: [1, 2, 3], earliestStart: "10:30", latestEnd: "20:30" },
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");

        expect(balance).toMatchObject({
            remainingMinutes: 2 * 60,
            remainingAllowableWorkdays: 0,
            existingWorkdaysWithCapacity: 3,
            existingWorkdayCapacityMinutes: 6 * 60,
            additionalWorkdayCapacityMinutes: 0,
            availableCapacityMinutes: 6 * 60,
            plannedWorkingDays: 0,
            plannedShiftBlocks: 1,
            suggestedShiftMinutes: 2 * 60,
            projectedShortfallMinutes: 0,
        });

        const proposal = proposeEmployeeShiftForDay(state, "a", "2026-10-12", () => "extension");
        expect(proposal).toEqual({
            valid: true,
            shift: {
                id: "extension", employeeId: "a", date: "2026-10-12",
                start: "16:30", end: "18:30",
            },
        });
    });

    it("counts fragmented existing-day capacity as separate shift blocks", () => {
        const state = createInitialPlannerState([
            { id: "middle", employeeId: "a", date: "2026-10-12", start: "13:30", end: "17:30" },
        ]);
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 8 * 60, maxDaysPerWeek: 1,
            maximumPaidMinutesPerDay: 8 * 60,
            availability: { days: [1], earliestStart: "10:30", latestEnd: "20:30" },
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");

        expect(balance).toMatchObject({
            remainingMinutes: 4 * 60,
            existingWorkdayCapacityMinutes: 4 * 60,
            additionalWorkdayCapacityMinutes: 0,
            availableCapacityMinutes: 4 * 60,
            plannedWorkingDays: 0,
            plannedShiftBlocks: 2,
            suggestedShiftMinutes: 2 * 60,
            projectedShortfallMinutes: 0,
        });
    });

    it("counts fragmented additional-day capacity as separate blocks without adding another day", () => {
        const plan = estimateWeeklyCapacityPlan([
            { existingWorkday: false, capacity: 4 * 60, blockCapacities: [2 * 60, 2 * 60] },
            { existingWorkday: false, capacity: 3 * 60, blockCapacities: [3 * 60] },
        ], 4 * 60, 2);

        expect(plan.plannedAdditionalDays).toHaveLength(1);
        expect(plan.plannedShiftBlocks).toBe(2);
    });

    it("uses feasible fragmented capacity for the suggested duration and preserves shortfall", () => {
        const state = createInitialPlannerState([
            { id: "middle", employeeId: "a", date: "2026-10-12", start: "12:30", end: "16:30" },
        ]);
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 12 * 60, maxDaysPerWeek: 1,
            maximumPaidMinutesPerDay: 8 * 60,
            availability: { days: [1], earliestStart: "10:30", latestEnd: "18:30" },
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");

        expect(balance).toMatchObject({
            remainingMinutes: 8 * 60,
            availableCapacityMinutes: 4 * 60,
            plannedShiftBlocks: 2,
            suggestedShiftMinutes: 2 * 60,
            projectedShortfallMinutes: 4 * 60,
        });
    });

    it("uses the contractual balance for a below-target shift proposal", () => {
        const state = createInitialPlannerState();
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 6 * 60, maxDaysPerWeek: 5,
            availability: { days: [1, 2], earliestStart: "10:30", latestEnd: "20:30" },
        }];

        const proposal = proposeEmployeeShiftForDay(state, "a", "2026-10-12", () => "below");

        expect(proposal).toEqual({
            valid: true,
            shift: { id: "below", employeeId: "a", date: "2026-10-12", start: "10:30", end: "16:30" },
        });
    });

    it("allows an optional fallback shift when the contractual target is exactly met", () => {
        const state = createInitialPlannerState([
            { id: "met", employeeId: "a", date: "2026-10-12", start: "10:30", end: "14:30" },
        ]);
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 4 * 60, maxDaysPerWeek: 5,
            availability: { days: [1, 2], earliestStart: "10:30", latestEnd: "20:30" },
        }];

        const proposal = proposeEmployeeShiftForDay(state, "a", "2026-10-13", () => "at-target");

        expect(getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12").optionalShiftMinutes)
            .toBe(2 * 60);

        expect(proposal).toEqual({
            valid: true,
            shift: { id: "at-target", employeeId: "a", date: "2026-10-13", start: "10:30", end: "12:30" },
        });
    });

    it("allows an optional fallback shift when the contractual target is exceeded", () => {
        const state = createInitialPlannerState([
            { id: "over", employeeId: "a", date: "2026-10-12", start: "10:30", end: "15:30" },
        ]);
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 4 * 60, maxDaysPerWeek: 5,
            availability: { days: [1, 2], earliestStart: "10:30", latestEnd: "20:30" },
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");
        const proposal = proposeEmployeeShiftForDay(state, "a", "2026-10-13", () => "above-target");

        expect(balance).toMatchObject({ remainingMinutes: 0, overMinutes: 60 });
        expect(proposal).toEqual({
            valid: true,
            shift: { id: "above-target", employeeId: "a", date: "2026-10-13", start: "10:30", end: "12:30" },
        });
    });

    it("caps optional overtime to the largest remaining contiguous capacity", () => {
        const state = createInitialPlannerState([
            { id: "over", employeeId: "a", date: "2026-10-12", start: "10:30", end: "15:30" },
        ]);
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 4 * 60, maxDaysPerWeek: 5,
            availability: { days: [1, 2], earliestStart: "10:30", latestEnd: "11:30" },
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");
        const proposal = proposeEmployeeShiftForDay(state, "a", "2026-10-13", () => "overtime");

        expect(balance.optionalShiftMinutes).toBe(60);
        expect(proposal).toEqual({
            valid: true,
            shift: { id: "overtime", employeeId: "a", date: "2026-10-13", start: "10:30", end: "11:30" },
        });
    });

    it("does not suggest optional overtime when no usable capacity remains", () => {
        const state = createInitialPlannerState([
            { id: "full", employeeId: "a", date: "2026-10-12", start: "10:30", end: "18:30" },
        ]);
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 4 * 60, maxDaysPerWeek: 1,
            maximumPaidMinutesPerDay: 8 * 60,
            availability: { days: [1], earliestStart: "10:30", latestEnd: "18:30" },
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");

        expect(balance).toMatchObject({
            remainingMinutes: 0,
            overMinutes: 4 * 60,
            availableCapacityMinutes: 0,
            optionalShiftMinutes: 0,
        });
    });
});
