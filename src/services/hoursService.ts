import { BREAK_RULES } from "../state/plannerState";
import { overlapsVacation } from "./vacationService";
import { getEmployeeContractualContributionMinutes } from "./breakPolicyService";

import type {
    EmployeeMonthSummary,
    EmployeeWeekSummary,
    Employee,
    PlannerState,
    Shift,
    VacationPeriod,
} from "../types/planning";

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;

export function timeToMinutes(time: string): number {
    const [hoursText, minutesText] = time.split(":");

    const hours = Number(hoursText);
    const minutes = Number(minutesText);

    if (
        !Number.isInteger(hours) ||
        !Number.isInteger(minutes) ||
        hours < 0 ||
        hours > 23 ||
        minutes < 0 ||
        minutes > 59
    ) {
        throw new Error(`Invalid time: ${time}`);
    }

    return hours * MINUTES_PER_HOUR + minutes;
}

export function minutesToTime(
    totalMinutes: number,
): string {
    const hours = Math.floor(
        totalMinutes / MINUTES_PER_HOUR,
    );

    const minutes =
        totalMinutes % MINUTES_PER_HOUR;

    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function getShiftDurationMinutes(
    shift: Shift,
): number {
    const startMinutes =
        timeToMinutes(shift.start);

    const endMinutes =
        timeToMinutes(shift.end);

    if (endMinutes <= startMinutes) {
        return 0;
    }

    return Math.min(
        endMinutes - startMinutes,
        MINUTES_PER_DAY,
    );
}

export function getBreakMinutes(
    shiftDurationMinutes: number,
): number {
    const rule = BREAK_RULES.find(
        ({ minimumShiftMinutes }) =>
            shiftDurationMinutes >=
            minimumShiftMinutes,
    );

    return rule?.breakMinutes ?? 0;
}

export function getPaidShiftMinutes(
    shift: Shift,
): number {
    const durationMinutes =
        getShiftDurationMinutes(shift);

    const breakMinutes =
        getBreakMinutes(
            durationMinutes,
        );

    return Math.max(
        durationMinutes - breakMinutes,
        0,
    );
}

export function getEmployeeScheduledMinutes(
    employeeId: string,
    shifts: Shift[],
): number {
    return shifts
        .filter(
            (shift) =>
                shift.employeeId ===
                employeeId,
        )
        .reduce(
            (total, shift) =>
                total +
                getShiftDurationMinutes(
                    shift,
                ),
            0,
        );
}

export function getEmployeeDaysWorked(
    employeeId: string,
    shifts: Shift[],
): number {
    const datesWorked =
        new Set(
            shifts
                .filter(
                    (shift) =>
                        shift.employeeId ===
                        employeeId,
                )
                .map(
                    (shift) =>
                        shift.date,
                ),
        );

    return datesWorked.size;
}

export function getEmployeeSaturdaysWorked(
    employeeId: string,
    shifts: Shift[],
): number {
    const saturdaysWorked =
        new Set(
            shifts
                .filter(
                    (shift) =>
                        shift.employeeId ===
                            employeeId &&
                        getDayOfWeek(
                            shift.date,
                        ) === 6,
                )
                .map(
                    (shift) =>
                        shift.date,
                ),
        );

    return saturdaysWorked.size;
}

export function getMonthShifts(
    shifts: Shift[],
    year: number,
    month: number,
): Shift[] {
    return shifts.filter(
        (shift) =>
            isDateInMonth(
                shift.date,
                year,
                month,
            ),
    );
}

export function getMonthlyTargetMinutes(
    weeklyTargetMinutes: number,
    year: number,
    month: number,
): number {
    const daysInMonth =
        new Date(
            Date.UTC(
                year,
                month,
                0,
            ),
        ).getUTCDate();

    return Math.round(
        weeklyTargetMinutes *
            (daysInMonth / 7),
    );
}

function getVacationTargetReductionMinutes(
    employee: Employee,
    vacations: VacationPeriod[],
    startDate: string,
    endDate: string,
    excludedDates: ReadonlySet<string> = new Set(),
): number {
    const availableDays = new Set(employee.availability.days);
    const targetDays = Math.min(employee.maxDaysPerWeek, availableDays.size);
    if (targetDays === 0 || employee.weeklyTargetMinutes <= 0) return 0;

    const vacationDaysByWeek = new Map<string, number>();
    for (let date = startDate; date <= endDate; date = addDaysToDateKey(date, 1)) {
        if (excludedDates.has(date) || !availableDays.has(getDayOfWeek(date)) ||
            !overlapsVacation(vacations, employee.id, date, date)) continue;
        const weekStart = getWeekStartDate(date);
        vacationDaysByWeek.set(weekStart, (vacationDaysByWeek.get(weekStart) ?? 0) + 1);
    }

    let reduction = 0;
    for (const days of vacationDaysByWeek.values()) {
        reduction += Math.round(employee.weeklyTargetMinutes * Math.min(days, targetDays) / targetDays);
    }
    return reduction;
}

export function getAdjustedWeeklyTargetMinutes(
    employee: Employee,
    vacations: VacationPeriod[],
    weekStart: string,
    weekEnd: string,
    excludedVacationReductionDates: ReadonlySet<string> = new Set(),
): number {
    return Math.max(0, employee.weeklyTargetMinutes -
        getVacationTargetReductionMinutes(
            employee, vacations, weekStart, weekEnd, excludedVacationReductionDates,
        ));
}

export function getAdjustedMonthlyTargetMinutes(
    employee: Employee,
    vacations: VacationPeriod[],
    year: number,
    month: number,
    excludedVacationReductionDates: ReadonlySet<string> = new Set(),
): number {
    const monthStart = createDateKey(year, month, 1);
    const monthEnd = createDateKey(year, month, new Date(Date.UTC(year, month, 0)).getUTCDate());
    return Math.max(0, getMonthlyTargetMinutes(employee.weeklyTargetMinutes, year, month) -
        getVacationTargetReductionMinutes(
            employee, vacations, monthStart, monthEnd, excludedVacationReductionDates,
        ));
}

export function getEmployeeMonthSummaries(
    state: PlannerState,
): EmployeeMonthSummary[] {
    const monthShifts =
        getMonthShifts(
            state.shifts,
            state.selectedYear,
            state.selectedMonth,
        );

    return state.employees.map(
        (employee) => {
            const holidayCredits = state.publicHolidayCredits.filter((credit) =>
                credit.employeeId === employee.id &&
                isDateInMonth(credit.date, state.selectedYear, state.selectedMonth));
            const shiftContribution = getEmployeeContractualContributionMinutes(
                employee.id, monthShifts, state.breakPolicy,
            );
            const publicHolidayCreditMinutes = holidayCredits.reduce(
                (total, credit) => total + (credit.creditMinutes ?? 0), 0,
            );
            return ({
            employeeId:
                employee.id,

            scheduledMinutes:
                getEmployeeScheduledMinutes(
                    employee.id,
                    monthShifts,
                ),

            contractualContributionMinutes: shiftContribution + publicHolidayCreditMinutes,
            shiftContractualContributionMinutes: shiftContribution,
            publicHolidayCreditMinutes,
            holidayResolutionStatus: holidayCredits.some(({ creditMinutes }) =>
                creditMinutes === null) ? "unresolved" : "resolved",

            daysWorked:
                getEmployeeDaysWorked(
                    employee.id,
                    monthShifts,
                ),

            saturdaysWorked:
                getEmployeeSaturdaysWorked(
                    employee.id,
                    monthShifts,
                ),
        }); },
    );
}

export function getEmployeeWeekSummaries(
    state: PlannerState,
): EmployeeWeekSummary[] {
    const weekStarts =
        getCalendarWeekStartsForMonth(
            state.selectedYear,
            state.selectedMonth,
        );

    const summaries:
        EmployeeWeekSummary[] = [];

    for (const weekStart of weekStarts) {
        const weekEnd =
            addDaysToDateKey(
                weekStart,
                6,
            );

        const weekShifts =
            state.shifts.filter(
                (shift) =>
                    shift.date >=
                        weekStart &&
                    shift.date <=
                        weekEnd,
            );

        const partialMonthWeek =
            !isDateInMonth(
                weekStart,
                state.selectedYear,
                state.selectedMonth,
            ) ||
            !isDateInMonth(
                weekEnd,
                state.selectedYear,
                state.selectedMonth,
            );

        for (
            const employee
            of state.employees
        ) {
            const scheduledMinutes =
                getEmployeeScheduledMinutes(
                    employee.id,
                    weekShifts,
                );
            const contractualContributionMinutes =
                getEmployeeContractualContributionMinutes(
                    employee.id, weekShifts, state.breakPolicy,
                );
            const holidayCredits = state.publicHolidayCredits.filter((credit) =>
                credit.employeeId === employee.id && credit.date >= weekStart && credit.date <= weekEnd);
            const positiveCreditDates = new Set(holidayCredits
                .filter(({ creditMinutes }) => creditMinutes !== null && creditMinutes > 0)
                .map(({ date }) => date));
            const publicHolidayCreditMinutes = holidayCredits.reduce(
                (total, credit) => total + (credit.creditMinutes ?? 0), 0,
            );
            const targetMinutes = getAdjustedWeeklyTargetMinutes(
                employee, state.vacations, weekStart, weekEnd, positiveCreditDates,
            );
            const totalContractualContribution = contractualContributionMinutes +
                publicHolidayCreditMinutes;

            summaries.push({
                employeeId:
                    employee.id,

                weekStart,

                weekEnd,

                scheduledMinutes,

                contractualContributionMinutes: totalContractualContribution,
                shiftContractualContributionMinutes: contractualContributionMinutes,
                publicHolidayCreditMinutes,
                holidayResolutionStatus: holidayCredits.some(({ creditMinutes }) =>
                    creditMinutes === null) ? "unresolved" : "resolved",

                targetMinutes:
                    targetMinutes,

                differenceMinutes:
                    totalContractualContribution -
                    targetMinutes,

                daysWorked:
                    getEmployeeDaysWorked(
                        employee.id,
                        weekShifts,
                    ),

                partialMonthWeek,
            });
        }
    }

    return summaries;
}

/**
 * Returns every Monday-starting calendar week that intersects the month.
 * Calendar display and weekly summaries use this Store-Hours-independent range.
 */
export function getCalendarWeekStartsForMonth(
    year: number,
    month: number,
): string[] {
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const firstWeekStart = getWeekStartDate(createDateKey(year, month, 1));
    const finalWeekStart = getWeekStartDate(createDateKey(year, month, daysInMonth));
    const weekStarts: string[] = [];

    for (
        let weekStart = firstWeekStart;
        weekStart <= finalWeekStart;
        weekStart = addDaysToDateKey(weekStart, 7)
    ) {
        weekStarts.push(weekStart);
    }

    return weekStarts;
}

/**
 * Selects generation weeks from operating dates inside the month.
 * Keep this separate from calendar week enumeration so generator behavior remains unchanged.
 */
export function getWeekStartsForMonth(
    year: number,
    month: number,
    openDays: readonly number[],
): string[] {
    const daysInMonth =
        new Date(
            Date.UTC(
                year,
                month,
                0,
            ),
        ).getUTCDate();

    const weekStarts =
        new Set<string>();

    for (
        let day = 1;
        day <= daysInMonth;
        day += 1
    ) {
        const date =
            createDateKey(
                year,
                month,
                day,
            );

        if (!openDays.includes(getDayOfWeek(date))) {
            continue;
        }

        weekStarts.add(
            getWeekStartDate(
                date,
            ),
        );
    }

    return [
        ...weekStarts,
    ].sort();
}

export function getWeekStartDate(
    date: string,
): string {
    const {
        year,
        month,
        day,
    } = parseDateKey(
        date,
    );

    const value =
        new Date(
            Date.UTC(
                year,
                month - 1,
                day,
            ),
        );

    const dayOfWeek =
        value.getUTCDay();

    const daysSinceMonday =
        (dayOfWeek + 6) % 7;

    value.setUTCDate(
        value.getUTCDate() -
            daysSinceMonday,
    );

    return formatUtcDate(
        value,
    );
}

export function getDayOfWeek(
    date: string,
): number {
    const {
        year,
        month,
        day,
    } = parseDateKey(
        date,
    );

    return new Date(
        Date.UTC(
            year,
            month - 1,
            day,
        ),
    ).getUTCDay();
}

export function isDateInMonth(
    date: string,
    year: number,
    month: number,
): boolean {
    const parsed =
        parseDateKey(
            date,
        );

    return (
        parsed.year === year &&
        parsed.month === month
    );
}

export function formatMinutes(
    totalMinutes: number,
): string {
    const sign =
        totalMinutes < 0
            ? "-"
            : "";

    const absoluteMinutes =
        Math.abs(
            totalMinutes,
        );

    const hours =
        Math.floor(
            absoluteMinutes /
                MINUTES_PER_HOUR,
        );

    const minutes =
        absoluteMinutes %
        MINUTES_PER_HOUR;

    return `${sign}${hours}:${String(minutes).padStart(2, "0")}`;
}

export function formatDifferenceMinutes(
    differenceMinutes: number,
): string {
    if (
        differenceMinutes === 0
    ) {
        return "On target";
    }

    const prefix =
        differenceMinutes > 0
            ? "+"
            : "";

    return `${prefix}${formatMinutes(differenceMinutes)}`;
}

export function createDateKey(
    year: number,
    month: number,
    day: number,
): string {
    return [
        year,
        String(month).padStart(
            2,
            "0",
        ),
        String(day).padStart(
            2,
            "0",
        ),
    ].join("-");
}

function addDaysToDateKey(
    date: string,
    days: number,
): string {
    const {
        year,
        month,
        day,
    } = parseDateKey(
        date,
    );

    const value =
        new Date(
            Date.UTC(
                year,
                month - 1,
                day,
            ),
        );

    value.setUTCDate(
        value.getUTCDate() +
            days,
    );

    return formatUtcDate(
        value,
    );
}

function parseDateKey(
    date: string,
): {
    year: number;
    month: number;
    day: number;
} {
    const match =
        /^(\d{4})-(\d{2})-(\d{2})$/.exec(
            date,
        );

    if (!match) {
        throw new Error(
            `Invalid date: ${date}`,
        );
    }

    const year =
        Number(match[1]);

    const month =
        Number(match[2]);

    const day =
        Number(match[3]);

    const value =
        new Date(
            Date.UTC(
                year,
                month - 1,
                day,
            ),
        );

    if (
        value.getUTCFullYear() !==
            year ||
        value.getUTCMonth() + 1 !==
            month ||
        value.getUTCDate() !==
            day
    ) {
        throw new Error(
            `Invalid date: ${date}`,
        );
    }

    return {
        year,
        month,
        day,
    };
}

function formatUtcDate(
    date: Date,
): string {
    const year =
        date.getUTCFullYear();

    const month =
        String(
            date.getUTCMonth() + 1,
        ).padStart(
            2,
            "0",
        );

    const day =
        String(
            date.getUTCDate(),
        ).padStart(
            2,
            "0",
        );

    return `${year}-${month}-${day}`;
}
