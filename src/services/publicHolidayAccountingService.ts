import { getEmployeeContractualContributionMinutes } from "./breakPolicyService";
import {
    getAdjustedMonthlyTargetMinutes,
    getAdjustedWeeklyTargetMinutes,
} from "./hoursService";

import type {
    Employee,
    EmployeePublicHolidayCredit,
    PlannerState,
    Shift,
} from "../types/planning";

export interface EmployeeContractualAccounting {
    effectiveTargetMinutes: number;
    shiftContractualContributionMinutes: number;
    publicHolidayCreditMinutes: number;
    totalContractualContributionMinutes: number;
    remainingContractualMinutes: number;
    contractualOvertimeMinutes: number;
    holidayResolutionStatus: "resolved" | "unresolved";
}

export function creditsForEmployeePeriod(
    credits: readonly EmployeePublicHolidayCredit[], employeeId: string,
    startDate: string, endDate: string,
): EmployeePublicHolidayCredit[] {
    return credits.filter((credit) => credit.employeeId === employeeId &&
        credit.date >= startDate && credit.date <= endDate);
}

export function getEmployeePeriodContractualAccounting(
    state: PlannerState,
    employee: Employee,
    startDate: string,
    endDate: string,
    targetPeriod: "week" | "month",
    shifts: readonly Shift[] = state.shifts,
): EmployeeContractualAccounting {
    const credits = creditsForEmployeePeriod(
        state.publicHolidayCredits, employee.id, startDate, endDate,
    );
    const positiveCreditDates = new Set(credits
        .filter(({ creditMinutes }) => creditMinutes !== null && creditMinutes > 0)
        .map(({ date }) => date));
    const effectiveTargetMinutes = targetPeriod === "week"
        ? getAdjustedWeeklyTargetMinutes(
            employee, state.vacations, startDate, endDate, positiveCreditDates,
        )
        : getAdjustedMonthlyTargetMinutes(
            employee, state.vacations, Number(startDate.slice(0, 4)),
            Number(startDate.slice(5, 7)), positiveCreditDates,
        );
    const periodShifts = shifts.filter(({ employeeId, date }) =>
        employeeId === employee.id && date >= startDate && date <= endDate);
    const shiftContribution = getEmployeeContractualContributionMinutes(
        employee.id, periodShifts, state.breakPolicy,
    );
    const holidayCredit = credits.reduce(
        (total, credit) => total + (credit.creditMinutes ?? 0), 0,
    );
    const total = shiftContribution + holidayCredit;
    return {
        effectiveTargetMinutes,
        shiftContractualContributionMinutes: shiftContribution,
        publicHolidayCreditMinutes: holidayCredit,
        totalContractualContributionMinutes: total,
        remainingContractualMinutes: Math.max(0, effectiveTargetMinutes - total),
        contractualOvertimeMinutes: Math.max(0, total - effectiveTargetMinutes),
        holidayResolutionStatus: credits.some(({ creditMinutes }) => creditMinutes === null)
            ? "unresolved" : "resolved",
    };
}

export function getEmployeeWeeklyContractualAccounting(
    state: PlannerState, employee: Employee, weekStart: string, weekEnd: string,
    shifts: readonly Shift[] = state.shifts,
): EmployeeContractualAccounting {
    return getEmployeePeriodContractualAccounting(
        state, employee, weekStart, weekEnd, "week", shifts,
    );
}

export function getEmployeeMonthlyContractualAccounting(
    state: PlannerState, employee: Employee, year: number, month: number,
    shifts: readonly Shift[] = state.shifts,
): EmployeeContractualAccounting {
    const start = `${year}-${String(month).padStart(2, "0")}-01`;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const end = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    return getEmployeePeriodContractualAccounting(
        state, employee, start, end, "month", shifts,
    );
}

export function weekHolidayResolutionStatus(
    state: PlannerState, weekStart: string, weekEnd: string,
): "resolved" | "unresolved" {
    const activeIds = new Set(state.employees
        .filter(({ status }) => status === "active").map(({ id }) => id));
    return state.publicHolidayCredits.some((credit) =>
        activeIds.has(credit.employeeId) && credit.date >= weekStart && credit.date <= weekEnd &&
        credit.creditMinutes === null) ? "unresolved" : "resolved";
}
