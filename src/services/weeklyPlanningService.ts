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
export const WEEKLY_OVERTIME_FALLBACK_SHIFT_MINUTES = 2 * 60;

export interface WeeklyEmployeeSchedulingBalance {
    targetMinutes: number;
    scheduledMinutes: number;
    remainingMinutes: number;
    overMinutes: number;
    remainingAllowableWorkdays: number;
    remainingWorkableDays: number;
    existingWorkdaysWithCapacity: number;
    plannedWorkingDays: number;
    plannedShiftBlocks: number;
    suggestedShiftMinutes: number;
    optionalShiftMinutes: number;
    existingWorkdayCapacityMinutes: number;
    additionalWorkdayCapacityMinutes: number;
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
    blockCapacities: number[];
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
    const usableIntervalMinutes = intervals
        .map((interval) => interval.end - interval.start)
        .filter((minutes) => minutes >= SCHEDULING_INCREMENT_MINUTES)
        .sort((left, right) => right - left);
    const capacity = Math.min(
        dailyRemaining,
        usableIntervalMinutes.reduce((total, minutes) => total + minutes, 0),
    );
    const selectedIntervals: number[] = [];
    let selectedCapacity = 0;
    for (const minutes of usableIntervalMinutes) {
        if (selectedCapacity >= capacity) break;
        selectedIntervals.push(minutes);
        selectedCapacity += minutes;
    }
    let unallocatedCapacity = capacity;
    const blockCapacities = selectedIntervals.map((minutes, index) => {
        const remainingBlocks = selectedIntervals.length - index - 1;
        const allocated = Math.min(
            minutes,
            unallocatedCapacity - remainingBlocks * SCHEDULING_INCREMENT_MINUTES,
        );
        unallocatedCapacity -= allocated;
        return allocated;
    }).filter((minutes) => minutes >= SCHEDULING_INCREMENT_MINUTES);
    return {
        capacity: blockCapacities.reduce((total, minutes) => total + minutes, 0),
        blockCapacities,
        intervals,
    };
}

function roundedSuggestedDuration(remainingMinutes: number, plannedDays: number): number {
    if (remainingMinutes <= 0 || plannedDays <= 0) return 0;
    const average = remainingMinutes / plannedDays;
    const rounded = Math.floor(average / SCHEDULING_INCREMENT_MINUTES) * SCHEDULING_INCREMENT_MINUTES;
    return Math.min(remainingMinutes, Math.max(Math.min(remainingMinutes, SCHEDULING_INCREMENT_MINUTES), rounded));
}

type DayCapacity = {
    existingWorkday: boolean;
    capacity: number;
    blockCapacities: number[];
};

export function estimateWeeklyCapacityPlan(
    capacitiesByDay: readonly DayCapacity[],
    remainingMinutes: number,
    remainingAllowableWorkdays: number,
): {
    existingDays: DayCapacity[];
    allowedAdditionalDays: DayCapacity[];
    plannedAdditionalDays: DayCapacity[];
    plannedShiftBlocks: number;
} {
    const existingDays = capacitiesByDay.filter(({ existingWorkday }) => existingWorkday);
    const allowedAdditionalDays = capacitiesByDay.filter(({ existingWorkday }) => !existingWorkday)
        .sort((left, right) => right.capacity - left.capacity)
        .slice(0, remainingAllowableWorkdays);
    const plannedAdditionalDays: DayCapacity[] = [];
    let plannedCapacity = existingDays.reduce((total, { capacity }) => total + capacity, 0);
    for (const day of allowedAdditionalDays) {
        if (plannedCapacity >= remainingMinutes) break;
        plannedAdditionalDays.push(day);
        plannedCapacity += day.capacity;
    }
    const blockCapacities = [...existingDays, ...plannedAdditionalDays]
        .flatMap(({ blockCapacities }) => blockCapacities)
        .sort((left, right) => right - left);
    let plannedShiftBlocks = 0;
    let accumulatedBlockCapacity = 0;
    for (const capacity of blockCapacities) {
        if (accumulatedBlockCapacity >= remainingMinutes) break;
        plannedShiftBlocks += 1;
        accumulatedBlockCapacity += capacity;
    }
    if (remainingMinutes === 0) plannedShiftBlocks = 0;
    return { existingDays, allowedAdditionalDays, plannedAdditionalDays, plannedShiftBlocks };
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
    const capacitiesByDay: DayCapacity[] = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index))
        .map((date) => {
            const schedulingCapacity = daySchedulingCapacity(state, employee, date);
            return {
            date,
            existingWorkday: daysWorked.has(date),
                capacity: schedulingCapacity?.capacity ?? 0,
                blockCapacities: schedulingCapacity?.blockCapacities ?? [],
            };
        })
        .filter(({ capacity }) => capacity > 0);
    const capacityPlan = estimateWeeklyCapacityPlan(
        capacitiesByDay, remainingMinutes, remainingAllowableWorkdays,
    );
    const existingWorkdayCapacities = capacityPlan.existingDays;
    const allAdditionalWorkdayCapacities = capacitiesByDay.filter(({ existingWorkday }) => !existingWorkday)
        .sort((left, right) => right.capacity - left.capacity);
    const additionalWorkdayCapacities = capacityPlan.allowedAdditionalDays;
    const existingWorkdayCapacityMinutes = existingWorkdayCapacities.reduce(
        (total, { capacity }) => total + capacity, 0,
    );
    const additionalWorkdayCapacityMinutes = additionalWorkdayCapacities.reduce(
        (total, { capacity }) => total + capacity, 0,
    );
    const availableCapacityMinutes = existingWorkdayCapacityMinutes + additionalWorkdayCapacityMinutes;
    const plannedShiftBlocks = capacityPlan.plannedShiftBlocks;
    const plannedWorkingDays = remainingMinutes === 0 ? 0 : capacityPlan.plannedAdditionalDays.length;
    const feasibleRemainingMinutes = Math.min(remainingMinutes, availableCapacityMinutes);
    const largestContiguousCapacity = [...existingWorkdayCapacities, ...additionalWorkdayCapacities]
        .flatMap(({ blockCapacities }) => blockCapacities)
        .reduce((largest, minutes) => Math.max(largest, minutes), 0);
    return {
        targetMinutes,
        scheduledMinutes,
        remainingMinutes,
        overMinutes: Math.max(0, scheduledMinutes - targetMinutes),
        remainingAllowableWorkdays,
        remainingWorkableDays: allAdditionalWorkdayCapacities.length,
        existingWorkdaysWithCapacity: existingWorkdayCapacities.length,
        plannedWorkingDays,
        plannedShiftBlocks,
        suggestedShiftMinutes: roundedSuggestedDuration(feasibleRemainingMinutes, plannedShiftBlocks),
        optionalShiftMinutes: remainingMinutes === 0
            ? Math.min(WEEKLY_OVERTIME_FALLBACK_SHIFT_MINUTES, largestContiguousCapacity)
            : 0,
        existingWorkdayCapacityMinutes,
        additionalWorkdayCapacityMinutes,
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
    if (capacity.capacity <= 0) {
        return { valid: false, message: "This employee has no remaining scheduling capacity on this day.", issues: [] };
    }
    const suggestedDuration = balance.remainingMinutes > 0
        ? balance.suggestedShiftMinutes
        : balance.optionalShiftMinutes;
    if (suggestedDuration <= 0) {
        return { valid: false, message: "This employee has no remaining scheduling capacity this week.", issues: [] };
    }
    const desiredDuration = Math.min(
        suggestedDuration,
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
