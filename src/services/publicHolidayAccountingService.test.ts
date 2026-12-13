import { describe, expect, it } from "vitest";
import { createInitialPlannerState } from "../state/plannerState";
import { getEmployeeWeeklyContractualAccounting } from "./publicHolidayAccountingService";

function holidayWeek(creditMinutes: number | null) {
    const state = createInitialPlannerState([], undefined, [{
        id: "vacation", employeeId: "a", startDate: "2026-10-12", endDate: "2026-10-16",
    }]);
    state.employees = [{
        ...state.employees[0]!, weeklyTargetMinutes: 35 * 60, maxDaysPerWeek: 5,
        availability: { days: [1, 2, 3, 4, 5] },
    }];
    state.calendarEvents = [{
        id: "holiday", date: "2026-10-14", name: "Public holiday",
        classification: "public-holiday",
    }];
    state.publicHolidayCredits = [{
        id: "credit", employeeId: "a", date: "2026-10-14", creditMinutes,
        ...(creditMinutes === null ? {} : { confirmedAt: "2026-10-01T10:00:00Z", confirmedBy: "manager" }),
    }];
    return state;
}

describe("public holiday contractual accounting", () => {
    it("uses positive holiday credit instead of vacation reduction on the same date", () => {
        const state = holidayWeek(7 * 60);
        const accounting = getEmployeeWeeklyContractualAccounting(
            state, state.employees[0]!, "2026-10-12", "2026-10-18",
        );

        expect(accounting).toMatchObject({
            effectiveTargetMinutes: 7 * 60,
            shiftContractualContributionMinutes: 0,
            publicHolidayCreditMinutes: 7 * 60,
            totalContractualContributionMinutes: 7 * 60,
            remainingContractualMinutes: 0,
            contractualOvertimeMinutes: 0,
            holidayResolutionStatus: "resolved",
        });
        expect(state.vacations[0]).toMatchObject({
            startDate: "2026-10-12", endDate: "2026-10-16",
        });
    });

    it("preserves vacation target reduction for confirmed zero credit", () => {
        const state = holidayWeek(0);
        expect(getEmployeeWeeklyContractualAccounting(
            state, state.employees[0]!, "2026-10-12", "2026-10-18",
        )).toMatchObject({
            effectiveTargetMinutes: 0,
            publicHolidayCreditMinutes: 0,
            holidayResolutionStatus: "resolved",
        });
    });

    it("keeps unresolved vacation overlap explicitly pending", () => {
        const state = holidayWeek(null);
        expect(getEmployeeWeeklyContractualAccounting(
            state, state.employees[0]!, "2026-10-12", "2026-10-18",
        )).toMatchObject({ holidayResolutionStatus: "unresolved" });
    });

    it("combines shift contribution and holiday credit and exposes contractual excess", () => {
        const state = holidayWeek(8 * 60);
        state.vacations = [];
        state.shifts = [{
            id: "worked-holiday", employeeId: "a", date: "2026-10-14",
            start: "10:30", end: "18:30",
        }];
        const accounting = getEmployeeWeeklyContractualAccounting(
            state, state.employees[0]!, "2026-10-12", "2026-10-18",
        );
        expect(accounting).toMatchObject({
            shiftContractualContributionMinutes: 8 * 60,
            publicHolidayCreditMinutes: 8 * 60,
            totalContractualContributionMinutes: 16 * 60,
            contractualOvertimeMinutes: 0,
        });

        state.employees[0]!.weeklyTargetMinutes = 10 * 60;
        expect(getEmployeeWeeklyContractualAccounting(
            state, state.employees[0]!, "2026-10-12", "2026-10-18",
        ).contractualOvertimeMinutes).toBe(6 * 60);
    });

    it("applies the active break contribution mode only to shifts", () => {
        const state = holidayWeek(60);
        state.vacations = [];
        state.employees[0]!.weeklyTargetMinutes = 5 * 60 + 45;
        state.shifts = [{ id: "five", employeeId: "a", date: "2026-10-12", start: "10:30", end: "15:30" }];
        state.breakPolicy = {
            contractualContributionMode: "exclude-breaks",
            rules: [{ minimumShiftMinutes: 300, breakMinutes: 15 }],
        };

        expect(getEmployeeWeeklyContractualAccounting(
            state, state.employees[0]!, "2026-10-12", "2026-10-18",
        )).toMatchObject({
            shiftContractualContributionMinutes: 4 * 60 + 45,
            publicHolidayCreditMinutes: 60,
            totalContractualContributionMinutes: 5 * 60 + 45,
        });
    });
});
