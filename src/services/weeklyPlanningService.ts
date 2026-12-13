import { availableHoursForDay } from "./availabilityService";
import { availableTeamForDay } from "./dayPlanningService";
import {
    getAdjustedWeeklyTargetMinutes,
    getDayOfWeek,
    getShiftDurationMinutes,
    minutesToTime,
    timeToMinutes,
} from "./hoursService";
import { getEffectiveMaximumScheduledMinutesPerDay } from "./shiftRules";
import { validateShiftChange } from "./validationService";
import type { Employee, PlannerState, Shift, ValidationIssue } from "../types/planning";
import { DEFAULT_MINIMUM_SCHEDULED_MINUTES_PER_DAY } from "./schedulingPolicyService";
import {
    calculateShiftDurations,
    findScheduledDurationForContractualContribution,
    getContractualContributionOptions,
    getEmployeeContractualContributionMinutes,
} from "./breakPolicyService";
import { weekContainsUnresolvedPublicHoliday } from "./storeHoursService";

const SCHEDULING_INCREMENT_MINUTES = 30;
export interface WeeklyEmployeeSchedulingBalance {
    targetMinutes: number;
    scheduledMinutes: number;
    contractualContributionMinutes: number;
    remainingMinutes: number;
    overMinutes: number;
    remainingAllowableWorkdays: number;
    remainingWorkableDays: number;
    existingWorkdaysWithCapacity: number;
    plannedWorkingDays: number;
    plannedShiftBlocks: number;
    suggestedShiftMinutes: number;
    existingWorkdayCapacityMinutes: number;
    additionalWorkdayCapacityMinutes: number;
    availableCapacityMinutes: number;
    automatedCapacityMinutes: number;
    automatedContractualCapacityMinutes: number;
    projectedShortfallMinutes: number;
    automationUnavailableReason: string | null;
    contractualGuidanceAvailable: boolean;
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
    const dailyRemaining = Math.max(0,
        getEffectiveMaximumScheduledMinutesPerDay(employee, state.maximumScheduledMinutesPerDay) - scheduled,
    );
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

type DayCapacity = {
    existingWorkday: boolean;
    capacity: number;
    blockCapacities: number[];
};

export function estimateWeeklyCapacityPlan(
    capacitiesByDay: readonly DayCapacity[],
    remainingMinutes: number,
    remainingAllowableWorkdays: number,
    minimumScheduledMinutesPerDay = DEFAULT_MINIMUM_SCHEDULED_MINUTES_PER_DAY,
): {
    existingDays: DayCapacity[];
    allowedAdditionalDays: DayCapacity[];
    plannedAdditionalDays: DayCapacity[];
    plannedShiftBlocks: number;
} {
    const automationEligibleDays = capacitiesByDay.map((day) => {
        const minimumBlock = day.existingWorkday
            ? SCHEDULING_INCREMENT_MINUTES
            : minimumScheduledMinutesPerDay;
        const blockCapacities = day.blockCapacities.filter((minutes) => minutes >= minimumBlock);
        return { ...day, blockCapacities, capacity: blockCapacities.reduce((total, minutes) => total + minutes, 0) };
    }).filter(({ capacity }) => capacity > 0);
    return planEligibleCapacities(
        automationEligibleDays, remainingMinutes, remainingAllowableWorkdays,
    );
}

function planEligibleCapacities(
    automationEligibleDays: readonly DayCapacity[],
    remainingMinutes: number,
    remainingAllowableWorkdays: number,
): ReturnType<typeof estimateWeeklyCapacityPlan> {
    const existingDays = automationEligibleDays.filter(({ existingWorkday }) => existingWorkday);
    const allowedAdditionalDays = automationEligibleDays.filter(({ existingWorkday }) => !existingWorkday)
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

function estimateWeeklyContractualCapacityPlan(
    capacitiesByDay: readonly DayCapacity[],
    remainingMinutes: number,
    remainingAllowableWorkdays: number,
    minimumScheduledMinutesPerDay: number,
    state: PlannerState,
): ReturnType<typeof estimateWeeklyCapacityPlan> {
    const contractualCapacities = capacitiesByDay.map((day) => {
        const minimumBlock = day.existingWorkday
            ? SCHEDULING_INCREMENT_MINUTES
            : minimumScheduledMinutesPerDay;
        const eligibleScheduledBlocks = day.blockCapacities.filter((minutes) => minutes >= minimumBlock);
        const blockCapacities = eligibleScheduledBlocks.map((minutes) => {
            const scheduled = findScheduledDurationForContractualContribution(
                Number.MAX_SAFE_INTEGER, minutes, state.breakPolicy,
                minimumBlock, SCHEDULING_INCREMENT_MINUTES,
            );
            return calculateShiftDurations(
                scheduled, state.breakPolicy,
            ).contractualContributionMinutes;
        });
        return {
            existingWorkday: day.existingWorkday,
            capacity: blockCapacities.reduce((total, minutes) => total + minutes, 0),
            blockCapacities,
        };
    });
    return planEligibleCapacities(
        contractualCapacities.filter(({ capacity }) => capacity > 0),
        remainingMinutes,
        remainingAllowableWorkdays,
    );
}

function getAchievableAutomatedContribution(
    capacitiesByDay: readonly DayCapacity[],
    remainingMinutes: number,
    remainingAllowableWorkdays: number,
    minimumScheduledMinutesPerDay: number,
    state: PlannerState,
): number {
    const days = capacitiesByDay.map((day) => {
        const minimum = day.existingWorkday
            ? SCHEDULING_INCREMENT_MINUTES
            : minimumScheduledMinutesPerDay;
        const blocks = day.blockCapacities
            .filter((capacity) => capacity >= minimum)
            .map((capacity) => getContractualContributionOptions(
                capacity, state.breakPolicy, minimum, SCHEDULING_INCREMENT_MINUTES,
            ))
            .filter((options) => options.length > 0);
        return {
            existingWorkday: day.existingWorkday,
            blocks,
            maximumContribution: blocks.reduce(
                (total, options) => total + Math.max(...options), 0,
            ),
        };
    }).filter(({ maximumContribution }) => maximumContribution > 0);
    const selectedDays = [
        ...days.filter(({ existingWorkday }) => existingWorkday),
        ...days.filter(({ existingWorkday }) => !existingWorkday)
            .sort((left, right) => right.maximumContribution - left.maximumContribution)
            .slice(0, remainingAllowableWorkdays),
    ];
    let achievable = new Set([0]);
    for (const options of selectedDays.flatMap(({ blocks }) => blocks)) {
        const next = new Set(achievable);
        for (const current of achievable) {
            for (const contribution of options) {
                if (current + contribution <= remainingMinutes) next.add(current + contribution);
            }
        }
        achievable = next;
    }
    return Math.max(...achievable);
}

export function getWeeklyEmployeeSchedulingBalance(
    state: PlannerState,
    employeeId: string,
    weekStart: string,
): WeeklyEmployeeSchedulingBalance {
    const employee = state.employees.find(({ id }) => id === employeeId);
    if (!employee) throw new Error(`Unknown employee ${employeeId}.`);
    const weekEnd = addDays(weekStart, 6);
    const contractualGuidanceAvailable = !weekContainsUnresolvedPublicHoliday(
        state.calendarEvents, weekStart,
    );
    const weekShifts = state.shifts.filter((shift) =>
        shift.employeeId === employeeId && shift.date >= weekStart && shift.date <= weekEnd);
    const scheduledMinutes = weekShifts.reduce(
        (total, shift) => total + getShiftDurationMinutes(shift), 0,
    );
    const contractualContributionMinutes = getEmployeeContractualContributionMinutes(
        employeeId, weekShifts, state.breakPolicy,
    );
    const targetMinutes = getAdjustedWeeklyTargetMinutes(
        employee, state.vacations, weekStart, weekEnd,
    );
    const remainingMinutes = Math.max(0, targetMinutes - contractualContributionMinutes);
    const minimumScheduledMinutesPerDay = state.minimumScheduledMinutesPerDay;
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
    const capacityPlan = estimateWeeklyContractualCapacityPlan(
        capacitiesByDay, remainingMinutes, remainingAllowableWorkdays,
        minimumScheduledMinutesPerDay, state,
    );
    const scheduledCapacityPlan = estimateWeeklyCapacityPlan(
        capacitiesByDay, Number.MAX_SAFE_INTEGER, remainingAllowableWorkdays,
        minimumScheduledMinutesPerDay,
    );
    const existingWorkdayCapacities = capacitiesByDay.filter(({ existingWorkday }) => existingWorkday);
    const allAdditionalWorkdayCapacities = capacitiesByDay.filter(({ existingWorkday }) => !existingWorkday)
        .sort((left, right) => right.capacity - left.capacity);
    const additionalWorkdayCapacities = allAdditionalWorkdayCapacities.slice(0, remainingAllowableWorkdays);
    const existingWorkdayCapacityMinutes = existingWorkdayCapacities.reduce(
        (total, { capacity }) => total + capacity, 0,
    );
    const additionalWorkdayCapacityMinutes = additionalWorkdayCapacities.reduce(
        (total, { capacity }) => total + capacity, 0,
    );
    const availableCapacityMinutes = existingWorkdayCapacityMinutes + additionalWorkdayCapacityMinutes;
    const automatedContractualCapacityMinutes = [
        ...capacityPlan.existingDays, ...capacityPlan.allowedAdditionalDays,
    ]
        .reduce((total, { capacity }) => total + capacity, 0);
    const automatedCapacityMinutes = [
        ...scheduledCapacityPlan.existingDays, ...scheduledCapacityPlan.allowedAdditionalDays,
    ].reduce((total, { capacity }) => total + capacity, 0);
    const plannedShiftBlocks = capacityPlan.plannedShiftBlocks;
    const plannedWorkingDays = remainingMinutes === 0 ? 0 : capacityPlan.plannedAdditionalDays.length;
    const feasibleAutomatedMinutes = getAchievableAutomatedContribution(
        capacitiesByDay, remainingMinutes, remainingAllowableWorkdays,
        minimumScheduledMinutesPerDay, state,
    );
    const minimumRecommendedMinutes = capacityPlan.existingDays.length > 0
        ? SCHEDULING_INCREMENT_MINUTES
        : minimumScheduledMinutesPerDay;
    const requestedContribution = plannedShiftBlocks > 0
        ? feasibleAutomatedMinutes / plannedShiftBlocks
        : 0;
    const maximumBlockCapacity = Math.max(0, ...capacitiesByDay.flatMap(({ blockCapacities }) => blockCapacities));
    const suggestedShiftMinutes = findScheduledDurationForContractualContribution(
        requestedContribution, maximumBlockCapacity, state.breakPolicy,
        minimumRecommendedMinutes, SCHEDULING_INCREMENT_MINUTES,
    );
    const automationUnavailableReason = suggestedShiftMinutes > 0
            ? null
            : remainingMinutes <= 0
                ? "Contractual target reached. Use Day Planning to schedule explicit overtime."
                : feasibleAutomatedMinutes === 0 && capacityPlan.existingDays.length === 0 &&
                    remainingMinutes < minimumScheduledMinutesPerDay
                    ? `The remaining contractual hours are below the ${formatDuration(minimumScheduledMinutesPerDay)} minimum hours required for a new worked day.`
                : automatedContractualCapacityMinutes === 0 && availableCapacityMinutes > 0
                    ? `No contiguous availability can satisfy the ${formatDuration(minimumScheduledMinutesPerDay)} minimum hours required for a new worked day.`
                    : feasibleAutomatedMinutes === 0 && availableCapacityMinutes > 0
                        ? "No permitted scheduled duration can add contractual hours without exceeding the target."
                        : "This employee has no remaining scheduling capacity this week.";
    return {
        targetMinutes,
        scheduledMinutes,
        contractualContributionMinutes,
        remainingMinutes,
        overMinutes: Math.max(0, contractualContributionMinutes - targetMinutes),
        remainingAllowableWorkdays,
        remainingWorkableDays: allAdditionalWorkdayCapacities.length,
        existingWorkdaysWithCapacity: existingWorkdayCapacities.length,
        plannedWorkingDays: contractualGuidanceAvailable ? plannedWorkingDays : 0,
        plannedShiftBlocks: contractualGuidanceAvailable ? plannedShiftBlocks : 0,
        suggestedShiftMinutes: contractualGuidanceAvailable ? suggestedShiftMinutes : 0,
        existingWorkdayCapacityMinutes,
        additionalWorkdayCapacityMinutes,
        availableCapacityMinutes,
        automatedCapacityMinutes,
        automatedContractualCapacityMinutes,
        projectedShortfallMinutes: contractualGuidanceAvailable
            ? Math.max(0, remainingMinutes - feasibleAutomatedMinutes) : 0,
        automationUnavailableReason: contractualGuidanceAvailable
            ? automationUnavailableReason
            : "Public holiday entitlement is unresolved for this week. Plan shifts manually until entitlement is confirmed.",
        contractualGuidanceAvailable,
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
    const suggestedDuration = balance.suggestedShiftMinutes;
    if (suggestedDuration <= 0) {
        return {
            valid: false,
            message: balance.automationUnavailableReason ??
                "This employee has no automatic shift recommendation for this week.",
            issues: [],
        };
    }
    const maximumDesiredDuration = Math.min(suggestedDuration, capacity.capacity);
    const minimumPlacement = alreadyWorksThisDay
        ? SCHEDULING_INCREMENT_MINUTES
        : state.minimumScheduledMinutesPerDay;
    const desiredDuration = findScheduledDurationForContractualContribution(
        balance.remainingMinutes, maximumDesiredDuration, state.breakPolicy,
        minimumPlacement, SCHEDULING_INCREMENT_MINUTES,
    );
    if (desiredDuration < minimumPlacement) {
        return {
            valid: false,
            message: `This day does not have enough remaining capacity to reach the ` +
                `${formatDuration(state.minimumScheduledMinutesPerDay)} minimum hours required for a new worked day.`,
            issues: [],
        };
    }
    const candidates = [...preferredIntervals(capacity.intervals, employee, date), ...capacity.intervals]
        .filter((interval) => interval.end - interval.start >= minimumPlacement);
    const fitting = candidates.find((interval) => interval.end - interval.start >= desiredDuration);
    const longest = candidates.reduce<{ start: number; end: number } | null>((best, interval) =>
        !best || interval.end - interval.start > best.end - best.start ? interval : best, null);
    const placement = fitting ?? longest;
    if (!placement) {
        return {
            valid: false,
            message: `No contiguous availability on this day can satisfy the ` +
                `${formatDuration(state.minimumScheduledMinutesPerDay)} minimum hours required for a new worked day.`,
            issues: [],
        };
    }
    const duration = findScheduledDurationForContractualContribution(
        balance.remainingMinutes,
        Math.min(desiredDuration, placement.end - placement.start),
        state.breakPolicy,
        minimumPlacement,
        SCHEDULING_INCREMENT_MINUTES,
    );
    if (duration < minimumPlacement) {
        return {
            valid: false,
            message: `No automatic shift on this day can satisfy the ` +
                `${formatDuration(state.minimumScheduledMinutesPerDay)} minimum hours required for a new worked day.`,
            issues: [],
        };
    }
    const shift: Shift = {
        id: idFactory(), employeeId, date,
        start: minutesToTime(placement.start), end: minutesToTime(placement.start + duration),
    };
    const projected = { ...state, shifts: [...state.shifts, shift] };
    const issues = validateShiftChange(state, projected, shift)
        .filter(({ severity }) => severity === "error");
    return issues.length
        ? { valid: false, message: issues[0]?.message ?? "This shift cannot be scheduled.", issues }
        : { valid: true, shift };
}

function formatDuration(minutes: number): string {
    return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}
