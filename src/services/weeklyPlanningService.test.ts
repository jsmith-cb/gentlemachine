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
            maximumScheduledMinutesPerDay: 8 * 60,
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
            maximumScheduledMinutesPerDay: 8 * 60,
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
            maximumScheduledMinutesPerDay: 8 * 60,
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
            maximumScheduledMinutesPerDay: 8 * 60,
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

    it("uses remaining fragments on an existing worked day because the combined day already meets the minimum", () => {
        const state = createInitialPlannerState([
            { id: "middle", employeeId: "a", date: "2026-10-12", start: "13:30", end: "17:30" },
        ]);
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 8 * 60, maxDaysPerWeek: 1,
            maximumScheduledMinutesPerDay: 8 * 60,
            availability: { days: [1], earliestStart: "10:30", latestEnd: "20:30" },
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");

        expect(balance).toMatchObject({
            remainingMinutes: 4 * 60,
            existingWorkdayCapacityMinutes: 4 * 60,
            additionalWorkdayCapacityMinutes: 0,
            availableCapacityMinutes: 4 * 60,
            plannedWorkingDays: 0,
            automatedCapacityMinutes: 4 * 60,
            plannedShiftBlocks: 2,
            suggestedShiftMinutes: 2 * 60,
            projectedShortfallMinutes: 0,
        });
    });

    it("reports no shortfall when a sub-minimum balance fits on an existing worked day", () => {
        const state = createInitialPlannerState([
            { id: "existing", employeeId: "a", date: "2026-10-12", start: "10:30", end: "12:30" },
        ]);
        state.minimumScheduledMinutesPerDay = 2 * 60;
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 3 * 60, maxDaysPerWeek: 1,
            maximumScheduledMinutesPerDay: 3 * 60,
            availability: { days: [1], earliestStart: "10:30", latestEnd: "15:30" },
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");

        expect(balance).toMatchObject({
            remainingMinutes: 60,
            existingWorkdayCapacityMinutes: 60,
            automatedCapacityMinutes: 60,
            suggestedShiftMinutes: 60,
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
            maximumScheduledMinutesPerDay: 8 * 60,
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

    it("recommends a shift exactly equal to a configured four-hour minimum", () => {
        const state = createInitialPlannerState();
        state.minimumScheduledMinutesPerDay = 4 * 60;
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 4 * 60, maxDaysPerWeek: 5,
            availability: { days: [1, 2], earliestStart: "10:30", latestEnd: "20:30" },
        }];

        expect(proposeEmployeeShiftForDay(state, "a", "2026-10-12", () => "minimum"))
            .toEqual({
                valid: true,
                shift: { id: "minimum", employeeId: "a", date: "2026-10-12", start: "10:30", end: "14:30" },
            });
    });

    it("can extend an existing worked day through separate contiguous fragments", () => {
        const state = createInitialPlannerState([
            { id: "middle", employeeId: "a", date: "2026-10-12", start: "12:30", end: "16:30" },
        ]);
        state.minimumScheduledMinutesPerDay = 3 * 60;
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 8 * 60, maxDaysPerWeek: 1,
            maximumScheduledMinutesPerDay: 8 * 60,
            availability: { days: [1], earliestStart: "10:30", latestEnd: "18:30" },
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");
        expect(balance).toMatchObject({
            remainingMinutes: 4 * 60,
            availableCapacityMinutes: 4 * 60,
            automatedCapacityMinutes: 4 * 60,
            suggestedShiftMinutes: 2 * 60,
            projectedShortfallMinutes: 0,
        });
        expect(proposeEmployeeShiftForDay(state, "a", "2026-10-12", () => "fragmented"))
            .toMatchObject({ valid: true });
    });

    it("does not recommend a shift when the destination's contiguous capacity is below the minimum", () => {
        const state = createInitialPlannerState();
        state.minimumScheduledMinutesPerDay = 4 * 60;
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 8 * 60, maxDaysPerWeek: 5,
            availability: { days: [1, 2], earliestStart: "10:30", latestEnd: "13:30" },
        }];

        expect(proposeEmployeeShiftForDay(state, "a", "2026-10-12", () => "short-window"))
            .toMatchObject({
                valid: false,
                message: "No contiguous availability can satisfy the 4:00 minimum hours required for a new worked day.",
            });
    });

    it("may add a shorter block when the combined worked day meets the minimum", () => {
        const state = createInitialPlannerState([
            { id: "existing", employeeId: "a", date: "2026-10-12", start: "10:30", end: "12:30" },
        ]);
        state.minimumScheduledMinutesPerDay = 4 * 60;
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 10 * 60, maxDaysPerWeek: 5,
            maximumScheduledMinutesPerDay: 4 * 60,
            availability: { days: [1, 2], earliestStart: "10:30", latestEnd: "16:30" },
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");
        expect(balance.suggestedShiftMinutes).toBe(3 * 60);
        expect(proposeEmployeeShiftForDay(state, "a", "2026-10-12", () => "too-short"))
            .toMatchObject({ valid: true });
    });

    it("does not automatically recommend overtime when the contractual target is exactly met", () => {
        const state = createInitialPlannerState([
            { id: "met", employeeId: "a", date: "2026-10-12", start: "10:30", end: "14:30" },
        ]);
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 4 * 60, maxDaysPerWeek: 5,
            availability: { days: [1, 2], earliestStart: "10:30", latestEnd: "20:30" },
        }];

        const proposal = proposeEmployeeShiftForDay(state, "a", "2026-10-13", () => "at-target");

        expect(proposal).toMatchObject({
            valid: false,
            message: "Contractual target reached. Use Day Planning to schedule explicit overtime.",
        });
    });

    it("does not automatically recommend overtime when the contractual target is exceeded", () => {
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
        expect(proposal).toMatchObject({ valid: false, message: expect.stringContaining("target reached") });
    });

    it("does not recommend a shift when the remaining contract balance is below the configured minimum", () => {
        const state = createInitialPlannerState();
        state.minimumScheduledMinutesPerDay = 4 * 60;
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 2 * 60, maxDaysPerWeek: 5,
            availability: { days: [1, 2], earliestStart: "10:30", latestEnd: "20:30" },
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");
        const proposal = proposeEmployeeShiftForDay(state, "a", "2026-10-13", () => "short");

        expect(balance).toMatchObject({
            remainingMinutes: 2 * 60,
            suggestedShiftMinutes: 0,
            projectedShortfallMinutes: 2 * 60,
        });
        expect(proposal).toMatchObject({
            valid: false,
            message: "The remaining contractual hours are below the 4:00 minimum hours required for a new worked day.",
        });
    });

    it("does not recommend a shift when no usable capacity remains", () => {
        const state = createInitialPlannerState([
            { id: "full", employeeId: "a", date: "2026-10-12", start: "10:30", end: "18:30" },
        ]);
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 4 * 60, maxDaysPerWeek: 1,
            maximumScheduledMinutesPerDay: 8 * 60,
            availability: { days: [1], earliestStart: "10:30", latestEnd: "18:30" },
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");

        expect(balance).toMatchObject({
            remainingMinutes: 0,
            overMinutes: 4 * 60,
            availableCapacityMinutes: 0,
            suggestedShiftMinutes: 0,
        });
    });

    it("uses contractual contribution for balances and recommends scheduled time without overtime", () => {
        const state = createInitialPlannerState();
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 7 * 60, maxDaysPerWeek: 1,
            maximumScheduledMinutesPerDay: 8 * 60,
            availability: { days: [1], earliestStart: "10:30", latestEnd: "18:30" },
        }];
        state.breakPolicy = {
            contractualContributionMode: "exclude-breaks",
            rules: [{ minimumShiftMinutes: 480, breakMinutes: 60 }],
        };

        expect(getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12")).toMatchObject({
            scheduledMinutes: 0,
            contractualContributionMinutes: 0,
            remainingMinutes: 7 * 60,
            suggestedShiftMinutes: 8 * 60,
        });

        state.shifts = [{
            id: "full", employeeId: "a", date: "2026-10-12", start: "10:30", end: "18:30",
        }];
        expect(getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12")).toMatchObject({
            scheduledMinutes: 8 * 60,
            contractualContributionMinutes: 7 * 60,
            remainingMinutes: 0,
            overMinutes: 0,
        });
    });

    it("re-evaluates a destination cap across a discontinuous break threshold", () => {
        const state = createInitialPlannerState();
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 3 * 60, maxDaysPerWeek: 1,
            maximumScheduledMinutesPerDay: 8 * 60,
            availability: { days: [1], earliestStart: "10:30", latestEnd: "15:00" },
        }];
        state.breakPolicy = {
            contractualContributionMode: "exclude-breaks",
            rules: [{ minimumShiftMinutes: 300, breakMinutes: 120 }],
        };

        const proposal = proposeEmployeeShiftForDay(state, "a", "2026-10-12", () => "new");

        expect(proposal).toEqual({
            valid: true,
            shift: { id: "new", employeeId: "a", date: "2026-10-12", start: "10:30", end: "13:30" },
        });
    });

    it("reports the contractual remainder that cannot be reached on 30-minute increments", () => {
        const state = createInitialPlannerState();
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 2 * 60 + 15, maxDaysPerWeek: 1,
            availability: { days: [1], earliestStart: "10:30", latestEnd: "18:30" },
        }];
        state.breakPolicy = { contractualContributionMode: "exclude-breaks", rules: [] };

        expect(getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12")).toMatchObject({
            remainingMinutes: 2 * 60 + 15,
            suggestedShiftMinutes: 2 * 60,
            projectedShortfallMinutes: 15,
        });
    });

    it("preserves exact contractual contribution while recommending scheduled increments", () => {
        const state = createInitialPlannerState();
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 4 * 60 + 45, maxDaysPerWeek: 1,
            availability: { days: [1], earliestStart: "10:30", latestEnd: "15:30" },
        }];
        state.breakPolicy = {
            contractualContributionMode: "exclude-breaks",
            rules: [{ minimumShiftMinutes: 300, breakMinutes: 15 }],
        };

        expect(getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12")).toMatchObject({
            remainingMinutes: 4 * 60 + 45,
            suggestedShiftMinutes: 5 * 60,
            projectedShortfallMinutes: 0,
        });
    });

    it("suppresses contractual recommendations while holiday entitlement is unresolved", () => {
        const state = createInitialPlannerState([
            { id: "scheduled", employeeId: "a", date: "2026-10-12", start: "10:30", end: "15:30" },
        ]);
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 20 * 60, maxDaysPerWeek: 5,
            availability: { days: [1, 2, 3, 4, 5, 6], earliestStart: "10:30", latestEnd: "20:30" },
        }];
        state.calendarEvents = [{
            id: "holiday", date: "2026-10-14", name: "Public holiday",
            classification: "public-holiday",
        }];
        state.publicHolidayCredits = [{
            id: "credit", employeeId: "a", date: "2026-10-14", creditMinutes: null,
        }];

        const balance = getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12");

        expect(balance).toMatchObject({
            scheduledMinutes: 5 * 60,
            contractualGuidanceAvailable: false,
            suggestedShiftMinutes: 0,
            plannedWorkingDays: 0,
            plannedShiftBlocks: 0,
            projectedShortfallMinutes: 0,
            automationUnavailableReason: expect.stringContaining("holiday entitlement"),
        });
        expect(proposeEmployeeShiftForDay(state, "a", "2026-10-13", () => "holiday"))
            .toMatchObject({ valid: false, message: expect.stringContaining("holiday entitlement") });
    });

    it("retains contractual recommendations in ordinary weeks", () => {
        const state = createInitialPlannerState([]);
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 20 * 60, maxDaysPerWeek: 5,
            availability: { days: [1, 2, 3, 4, 5, 6], earliestStart: "10:30", latestEnd: "20:30" },
        }];

        expect(getWeeklyEmployeeSchedulingBalance(state, "a", "2026-10-12"))
            .toMatchObject({
                contractualGuidanceAvailable: true,
                remainingMinutes: 20 * 60,
                suggestedShiftMinutes: 6 * 60 + 30,
                projectedShortfallMinutes: 0,
            });
    });
});
