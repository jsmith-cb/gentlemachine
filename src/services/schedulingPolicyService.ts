import { MAXIMUM_STANDARD_SHIFT_MINUTES } from "./shiftDurationPolicy";

export const DEFAULT_MINIMUM_SCHEDULED_MINUTES_PER_DAY = 120;
export const DEFAULT_MAXIMUM_SCHEDULED_MINUTES_PER_DAY = MAXIMUM_STANDARD_SHIFT_MINUTES;
export const MINIMUM_SCHEDULING_BOUNDARY_MINUTES = 30;
export const MAXIMUM_SCHEDULING_BOUNDARY_MINUTES = MAXIMUM_STANDARD_SHIFT_MINUTES;
export const SCHEDULING_BOUNDARY_INCREMENT_MINUTES = 30;

export function isValidSchedulingBoundary(value: unknown): value is number {
    return Number.isInteger(value) &&
        (value as number) >= MINIMUM_SCHEDULING_BOUNDARY_MINUTES &&
        (value as number) <= MAXIMUM_SCHEDULING_BOUNDARY_MINUTES &&
        (value as number) % SCHEDULING_BOUNDARY_INCREMENT_MINUTES === 0;
}

export function isValidBusinessSchedulingPolicy(
    minimumScheduledMinutesPerDay: unknown,
    maximumScheduledMinutesPerDay: unknown,
): boolean {
    return isValidSchedulingBoundary(minimumScheduledMinutesPerDay) &&
        isValidSchedulingBoundary(maximumScheduledMinutesPerDay) &&
        minimumScheduledMinutesPerDay <= maximumScheduledMinutesPerDay;
}

export function isValidEmployeeMaximumScheduledMinutesPerDay(
    value: unknown,
    minimumScheduledMinutesPerDay: number,
    maximumScheduledMinutesPerDay: number,
): value is number {
    return isValidSchedulingBoundary(value) &&
        value >= minimumScheduledMinutesPerDay && value <= maximumScheduledMinutesPerDay;
}
