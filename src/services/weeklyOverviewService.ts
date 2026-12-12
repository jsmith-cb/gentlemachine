import type { PlannerState } from "../types/planning";
import {
    getShiftBreakMinutes,
    getShiftContractualContributionMinutes,
} from "./breakPolicyService";
import { getCoverageAssessmentForDates, getStaffingProfileForDates } from "./coverageService";
import {
    getAdjustedWeeklyTargetMinutes,
    getShiftDurationMinutes,
} from "./hoursService";
import { getOpenOperatingDays } from "./storeHoursService";

function addDays(date: string, days: number): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function dateForWeekday(weekStart: string, weekday: number): string {
    return addDays(weekStart, weekday === 0 ? 6 : weekday - 1);
}

export function getWeeklyBusinessOverview(state: PlannerState, weekStart: string) {
    const weekEnd = addDays(weekStart, 6);
    const weekShifts = state.shifts.filter(({ date }) => date >= weekStart && date <= weekEnd);
    const activeEmployees = state.employees.filter(({ status }) => status === "active");
    const employeeContractual = activeEmployees.map((employee) => {
        const targetMinutes = getAdjustedWeeklyTargetMinutes(
            employee, state.vacations, weekStart, weekEnd,
        );
        const contributionMinutes = weekShifts
            .filter(({ employeeId }) => employeeId === employee.id)
            .reduce((total, shift) =>
                total + getShiftContractualContributionMinutes(shift, state.breakPolicy), 0);
        return { employeeId: employee.id, targetMinutes, contributionMinutes };
    });
    const targetMinutes = employeeContractual.reduce((total, value) => total + value.targetMinutes, 0);
    const contributionMinutes = employeeContractual.reduce(
        (total, value) => total + value.contributionMinutes, 0,
    );
    const creditedMinutes = employeeContractual.reduce(
        (total, value) => total + Math.min(value.contributionMinutes, value.targetMinutes), 0,
    );
    const scheduledMinutes = weekShifts.reduce(
        (total, shift) => total + getShiftDurationMinutes(shift), 0,
    );
    const breakMinutes = weekShifts.reduce(
        (total, shift) => total + getShiftBreakMinutes(shift, state.breakPolicy), 0,
    );
    const operatingDates = getOpenOperatingDays(state.storeHours)
        .map((weekday) => dateForWeekday(weekStart, weekday));

    const coverage = getCoverageAssessmentForDates(state, operatingDates);
    const staffingProfile = getStaffingProfileForDates(state, operatingDates);

    return {
        contractual: {
            contributionMinutes,
            targetMinutes,
            fulfillmentPercent: targetMinutes === 0
                ? null
                : Math.min(100, Math.floor((creditedMinutes / targetMinutes) * 100)),
            employeesMet: employeeContractual.filter(
                ({ contributionMinutes: contribution, targetMinutes: target }) => contribution >= target,
            ).length,
            employeeCount: employeeContractual.length,
            shortfallMinutes: employeeContractual.reduce(
                (total, value) => total + Math.max(0, value.targetMinutes - value.contributionMinutes), 0,
            ),
            overtimeMinutes: employeeContractual.reduce(
                (total, value) => total + Math.max(0, value.contributionMinutes - value.targetMinutes), 0,
            ),
        },
        coverage: {
            ...coverage,
            daily: coverage.daily.map((day) => ({
                ...day,
                scheduledMinutes: weekShifts.filter(({ date }) => date === day.date)
                    .reduce((total, shift) => total + getShiftDurationMinutes(shift), 0),
            })),
        },
        staffingProfile,
        workforce: {
            scheduledMinutes,
            breakMinutes,
            workingMinutes: scheduledMinutes - breakMinutes,
            workingDays: new Set(weekShifts.map(({ employeeId, date }) => `${employeeId}:${date}`)).size,
        },
    };
}
