import { availableHoursForDay } from "./availabilityService";
import { availableTeamForDay } from "./dayPlanningService";
import {
    getAdjustedWeeklyTargetMinutes,
    getDayOfWeek,
    getShiftDurationMinutes,
    minutesToTime,
    timeToMinutes,
} from "./hoursService";
import { getEffectiveMaximumPaidMinutesPerDay } from "./shiftRules";
import { validateShift } from "./validationService";
import type { Employee, PlannerState, Shift, ValidationIssue } from "../types/planning";

const SCHEDULING_INCREMENT_MINUTES = 30;

export interface WeeklyEmployeeSchedulingBalance {
    targetMinutes: number;
    scheduledMinutes: number;
    remainingMinutes: number;
    overMinutes: number;
    remainingAllowableWorkdays: number;
    remainingWorkableDays: number;
    plannedWorkingDays: number;
    suggestedShiftMinutes: number;
    availableCapacityMinutes: number;
    projectedShortfallMinutes: number;
}

export type WeeklyDropProposal =
    | { valid: true; shift: Shift }
    | { valid: false; message: string; issues: ValidationIssue[] };

function addDays(date: string, amount: number): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
}

function employeeShiftsForDate(state: PlannerState, employeeId: string, date: string): Shift[] {
    return state.shifts.filter((shift) => shift.employeeId === employeeId && shift.date === date);
}

function freeIntervals(start: number, end: number, shifts: readonly Shift[]): Array<{ start: number; end: number }> {
    const occupied = shifts.map((shift) => ({
        start: Math.max(start, timeToMinutes(shift.start)),
        end: Math.min(end, timeToMinutes(shift.end)),
    })).filter((interval) => interval.start < interval.end)
        .sort((left, right) => left.start - right.start);
    const intervals: Array<{ start: number; end: number }> = [];
    let cursor = start;
    for (const interval of occupied) {
        if (interval.start > cursor) intervals.push({ start: cursor, end: interval.start });
        cursor = Math.max(cursor, interval.end);
    }
    if (cursor < end) intervals.push({ start: cursor, end });
    return intervals;
}

function daySchedulingCapacity(state: PlannerState, employee: Employee, date: string): {
    capacity: number;
    intervals: Array<{ start: number; end: number }>;
} | null {
    const availability = availableTeamForDay(state, date)
        .find(({ employee: candidate }) => candidate.id === employee.id);
    if (!availability) return null;
    const legalStart = timeToMinutes(availability.start);
    const legalEnd = timeToMinutes(availability.end);
    const existing = employeeShiftsForDate(state, employee.id, date);
    const scheduled = existing.reduce((total, shift) => total + getShiftDurationMinutes(shift), 0);
    const dailyRemaining = Math.max(0, getEffectiveMaximumPaidMinutesPerDay(employee) - scheduled);
    const intervals = freeIntervals(legalStart, legalEnd, existing);
    const longestInterval = intervals.reduce(
        (longest, interval) => Math.max(longest, interval.end - interval.start), 0,
    );
    return { capacity: Math.min(dailyRemaining, longestInterval), intervals };
}

function roundedSuggestedDuration(remainingMinutes: number, plannedDays: number): number {
    if (remainingMinutes <= 0 || plannedDays <= 0) return 0;
    const average = remainingMinutes / plannedDays;
    const rounded = Math.floor(average / SCHEDULING_INCREMENT_MINUTES) * SCHEDULING_INCREMENT_MINUTES;
    return Math.min(remainingMinutes, Math.max(Math.min(remainingMinutes, SCHEDULING_INCREMENT_MINUTES), rounded));
}

export function getWeeklyEmployeeSchedulingBalance(
    state: PlannerState,
    employeeId: string,
    weekStart: string,
): WeeklyEmployeeSchedulingBalance {
    const employee = state.employees.find(({ id }) => id === employeeId);
    if (!employee) throw new Error(`Unknown employee ${employeeId}.`);
    const weekEnd = addDays(weekStart, 6);
    const weekShifts = state.shifts.filter((shift) =>
        shift.employeeId === employeeId && shift.date >= weekStart && shift.date <= weekEnd);
    const scheduledMinutes = weekShifts.reduce(
        (total, shift) => total + getShiftDurationMinutes(shift), 0,
    );
    const targetMinutes = getAdjustedWeeklyTargetMinutes(
        employee, state.vacations, weekStart, weekEnd,
    );
    const remainingMinutes = Math.max(0, targetMinutes - scheduledMinutes);
    const daysWorked = new Set(weekShifts.map(({ date }) => date));
    const remainingAllowableWorkdays = Math.max(0, employee.maxDaysPerWeek - daysWorked.size);
    const allCapacities = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index))
        .filter((date) => !daysWorked.has(date))
        .map((date) => daySchedulingCapacity(state, employee, date)?.capacity ?? 0)
        .filter((capacity) => capacity > 0)
        .sort((left, right) => right - left);
    const capacities = allCapacities.slice(0, remainingAllowableWorkdays);
    const availableCapacityMinutes = capacities.reduce((total, capacity) => total + capacity, 0);
    let plannedWorkingDays = 0;
    let accumulatedCapacity = 0;
    for (const capacity of capacities) {
        plannedWorkingDays += 1;
        accumulatedCapacity += capacity;
        if (accumulatedCapacity >= remainingMinutes) break;
    }
    if (remainingMinutes === 0) plannedWorkingDays = 0;
    return {
        targetMinutes,
        scheduledMinutes,
        remainingMinutes,
        overMinutes: Math.max(0, scheduledMinutes - targetMinutes),
        remainingAllowableWorkdays,
        remainingWorkableDays: allCapacities.length,
        plannedWorkingDays,
        suggestedShiftMinutes: roundedSuggestedDuration(remainingMinutes, plannedWorkingDays),
        availableCapacityMinutes,
        projectedShortfallMinutes: Math.max(0, remainingMinutes - availableCapacityMinutes),
    };
}

function preferredIntervals(
    intervals: Array<{ start: number; end: number }>, employee: Employee, date: string,
): Array<{ start: number; end: number }> {
    const preferred = availableHoursForDay(employee.availability, getDayOfWeek(date));
    if (!preferred.earliestStart && !preferred.latestEnd) return [];
    const preferredStart = preferred.earliestStart ? timeToMinutes(preferred.earliestStart) : 0;
    const preferredEnd = preferred.latestEnd ? timeToMinutes(preferred.latestEnd) : 24 * 60;
    return intervals.map((interval) => ({
        start: Math.max(interval.start, preferredStart),
        end: Math.min(interval.end, preferredEnd),
    })).filter((interval) => interval.start < interval.end);
}

export function proposeEmployeeShiftForDay(
    state: PlannerState,
    employeeId: string,
    date: string,
    idFactory: () => string,
): WeeklyDropProposal {
    const employee = state.employees.find(({ id }) => id === employeeId);
    if (!employee) return { valid: false, message: "This employee could not be found.", issues: [] };
    const capacity = daySchedulingCapacity(state, employee, date);
    if (!capacity) {
        return { valid: false, message: "This employee is not available on this day.", issues: [] };
    }
    const weekStart = addDays(date, -((getDayOfWeek(date) + 6) % 7));
    const balance = getWeeklyEmployeeSchedulingBalance(state, employeeId, weekStart);
    const alreadyWorksThisDay = employeeShiftsForDate(state, employeeId, date).length > 0;
    if (!alreadyWorksThisDay && balance.remainingAllowableWorkdays <= 0) {
        return { valid: false, message: "This employee has reached their maximum working days for the week.", issues: [] };
    }
    if (balance.remainingMinutes <= 0) {
        return { valid: false, message: "This employee has no contracted hours remaining this week.", issues: [] };
    }
    if (capacity.capacity <= 0) {
        return { valid: false, message: "This employee has no remaining scheduling capacity on this day.", issues: [] };
    }
    const desiredDuration = Math.min(
        balance.suggestedShiftMinutes || balance.remainingMinutes,
        balance.remainingMinutes,
        capacity.capacity,
    );
    const candidates = [...preferredIntervals(capacity.intervals, employee, date), ...capacity.intervals];
    const fitting = candidates.find((interval) => interval.end - interval.start >= desiredDuration);
    const longest = candidates.reduce<{ start: number; end: number } | null>((best, interval) =>
        !best || interval.end - interval.start > best.end - best.start ? interval : best, null);
    const placement = fitting ?? longest;
    if (!placement) {
        return { valid: false, message: "This employee has no free time remaining on this day.", issues: [] };
    }
    const duration = Math.min(desiredDuration, placement.end - placement.start);
    const shift: Shift = {
        id: idFactory(), employeeId, date,
        start: minutesToTime(placement.start), end: minutesToTime(placement.start + duration),
    };
    const projected = { ...state, shifts: [...state.shifts, shift] };
    const issues = validateShift(projected, shift).filter(({ severity }) => severity === "error");
    return issues.length
        ? { valid: false, message: issues[0]?.message ?? "This shift cannot be scheduled.", issues }
        : { valid: true, shift };
}
