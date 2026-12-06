import { getShiftDurationMinutes } from "./hoursService";
import type { Employee, Shift } from "../types/planning";

export function getEffectiveMaximumScheduledMinutesPerDay(
    employee: Employee,
    businessMaximumScheduledMinutesPerDay: number,
): number {
    return employee.maximumScheduledMinutesPerDay ?? businessMaximumScheduledMinutesPerDay;
}

export function getEmployeeScheduledMinutesForDate(
    shifts: readonly Shift[], employeeId: string, date: string,
): number {
    return shifts.filter((shift) =>
        shift.employeeId === employeeId && shift.date === date,
    ).reduce((total, shift) => total + getShiftDurationMinutes(shift), 0);
}

export function remainingEmployeeScheduledMinutesForDate(
    employee: Employee, shifts: readonly Shift[], date: string,
    businessMaximumScheduledMinutesPerDay: number,
): number {
    return Math.max(
        0,
        getEffectiveMaximumScheduledMinutesPerDay(employee, businessMaximumScheduledMinutesPerDay) -
            getEmployeeScheduledMinutesForDate(shifts, employee.id, date),
    );
}

export function exceedsEmployeeDailyScheduledMaximum(
    employee: Employee, shifts: readonly Shift[], date: string,
    businessMaximumScheduledMinutesPerDay: number,
): boolean {
    return getEmployeeScheduledMinutesForDate(shifts, employee.id, date) >
        getEffectiveMaximumScheduledMinutesPerDay(employee, businessMaximumScheduledMinutesPerDay);
}

export function shiftsWithCandidate(
    shifts: readonly Shift[], candidate: Shift,
): Shift[] {
    const matchesCandidate = (shift: Shift): boolean =>
        shift.id === candidate.id && shift.date === candidate.date;
    const replaced = shifts.some(matchesCandidate);
    return [
        ...shifts.map((shift) => matchesCandidate(shift) ? candidate : shift),
        ...(replaced ? [] : [candidate]),
    ];
}
