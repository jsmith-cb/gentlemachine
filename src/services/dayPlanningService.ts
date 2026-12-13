import { legalAvailabilityHours } from "./availabilityService";
import { getDayOfWeek, minutesToTime, timeToMinutes } from "./hoursService";
import { overlapsVacation } from "./vacationService";
import { overlapsSickness } from "./sicknessService";
import { getOperatingHoursForDate } from "./storeHoursService";
import { isProhibitedOvertimeIssue, validateShiftChange } from "./validationService";
import type { Employee, PlannerState, Shift } from "../types/planning";

export interface DayPlanningAvailability {
    employee: Employee;
    start: string;
    end: string;
    fullDay: boolean;
}

export function moveShiftWithinDay(
    shift: Shift,
    deltaMinutes: number,
    openingMinutes: number,
    closingMinutes: number,
): Shift {
    const start = timeToMinutes(shift.start);
    const end = timeToMinutes(shift.end);
    const boundedDelta = Math.max(openingMinutes - start, Math.min(closingMinutes - end, deltaMinutes));
    return { ...shift, start: minutesToTime(start + boundedDelta), end: minutesToTime(end + boundedDelta) };
}

/** A read model for the Planner UI; Team availability remains authoritative. */
export function availableTeamForDay(state: PlannerState, date: string): DayPlanningAvailability[] {
    const day = getDayOfWeek(date);
    const operating = getOperatingHoursForDate(state.storeHours, date, state.operatingExceptions);
    if (!operating) return [];
    const opening = timeToMinutes(operating.open);
    const closing = timeToMinutes(operating.close);
    return state.employees.flatMap((employee) => {
        if (employee.status !== "active" || !employee.availability.days.includes(day) ||
            overlapsVacation(state.vacations, employee.id, date, date) ||
            overlapsSickness(state.sicknesses, employee.id, date, date)) return [];
        const hours = legalAvailabilityHours(employee.availability);
        const start = Math.max(opening, hours.earliestStart ? timeToMinutes(hours.earliestStart) : opening);
        const end = Math.min(closing, hours.latestEnd ? timeToMinutes(hours.latestEnd) : closing);
        if (start >= end) return [];
        const toTime = (minutes: number): string =>
            `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
        return [{ employee, start: toTime(start), end: toTime(end), fullDay: start === opening && end === closing }];
    });
}

/** Assemble the one canonical shift list that is persisted after Save all. */
export function applyDayPlanningChanges(shifts: Shift[], upserts: Shift[], deletions: string[]): Shift[] {
    const identity = (shift: Pick<Shift, "id" | "date">): string => `${shift.id}\u0000${shift.date}`;
    const changes = new Map(upserts.map((shift) => [identity(shift), shift]));
    const removed = new Set(deletions);
    return [
        ...shifts.filter(({ id }) => !removed.has(id)).map((shift) => changes.get(identity(shift)) ?? shift),
        ...upserts.filter((upsert) => !shifts.some((shift) => identity(shift) === identity(upsert)) && !removed.has(upsert.id)),
    ];
}

/**
 * Check an edit against the latest accepted Day Planning working state.
 * Existing prohibited overtime may be reduced, but a later edit may not increase it again.
 */
export function getDayPlanningTransitionError(
    state: PlannerState,
    acceptedDrafts: readonly Shift[],
    deletions: readonly string[],
    candidate: Shift,
): string | null {
    const baselineShifts = applyDayPlanningChanges(
        state.shifts, [...acceptedDrafts], [...deletions],
    );
    const proposedDrafts = [
        ...acceptedDrafts.filter(({ id, date }) => id !== candidate.id || date !== candidate.date),
        candidate,
    ];
    const proposedShifts = applyDayPlanningChanges(
        state.shifts, proposedDrafts, [...deletions],
    );
    const previousShift = baselineShifts.find(({ id, date }) =>
        id === candidate.id && date === candidate.date);
    return validateShiftChange(
        { ...state, shifts: baselineShifts },
        { ...state, shifts: proposedShifts },
        candidate,
        previousShift,
    ).find(isProhibitedOvertimeIssue)?.message ?? null;
}
