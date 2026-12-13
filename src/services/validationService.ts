import {
    getDayOfWeek,
    getAdjustedMonthlyTargetMinutes,
    getCalendarWeekStartsForMonth,
    getEmployeeDaysWorked,
    getEmployeeWeekSummaries,
    getAdjustedWeeklyTargetMinutes,
    getMonthShifts,
    getShiftDurationMinutes,
    getWeekStartDate,
    timeToMinutes,
} from "./hoursService";

import {
    getCoverageGapsForDate,
} from "./coverageService";
import { employeeFullName } from "./employeeIdentity";
import { legalAvailabilityHours } from "./availabilityService";
import { overlapsVacation } from "./vacationService";
import { overlapsSickness } from "./sicknessService";
import { activeEmployees } from "./teamService";
import {
    exceedsEmployeeDailyScheduledMaximum,
    getEmployeeScheduledMinutesForDate,
    getEffectiveMaximumScheduledMinutesPerDay,
    shiftsWithCandidate,
} from "./shiftRules";
import { getOperatingHoursForDate } from "./storeHoursService";
import { getEmployeeContractualContributionMinutes } from "./breakPolicyService";

import type {
    PlannerState,
    Shift,
    ValidationIssue,
} from "../types/planning";

/** Coverage describes schedule completeness, not whether an individual shift is structurally safe to persist. */
export function isSchedulePersistenceBlockingIssue(issue: ValidationIssue): boolean {
    return issue.severity === "error" && issue.category !== "coverage";
}

export function isProhibitedOvertimeIssue(issue: ValidationIssue): boolean {
    return issue.severity === "error" && issue.category === "hours" &&
        issue.message.startsWith("Overtime is disabled");
}

export function validateShift(
    state: PlannerState,
    shift: Shift,
    existingShift = false,
    today = localTodayDateKey(),
): ValidationIssue[] {
    const issues:
        ValidationIssue[] = [];

    validateShiftTime(
        shift,
        issues,
    );

    validateStoreHours(state, shift, issues);

    validateEmployeeAvailability(
        state,
        shift,
        issues,
        existingShift,
        today,
    );

    if (!existingShift && shift.date >= today) validateDailyScheduledMaximum(
        state, shift, shiftsWithCandidate(state.shifts, shift), issues,
    );

    return issues;
}

/**
 * Validates one explicit shift change against the schedule that existed before it.
 * Existing prohibited overtime may be reduced in drafts, but may not be introduced or increased.
 */
export function validateShiftChange(
    baselineState: PlannerState,
    proposedState: PlannerState,
    shift: Shift,
    previousShift?: Shift,
    existingShift = false,
    today = localTodayDateKey(),
): ValidationIssue[] {
    return [
        ...validateShift(proposedState, shift, existingShift, today),
        ...validateProhibitedOvertimeIncrease(
            baselineState, proposedState, shift.employeeId,
            [shift.date, ...(previousShift ? [previousShift.date] : [])],
        ),
    ];
}

export function validateProhibitedOvertimeIncrease(
    baselineState: PlannerState,
    proposedState: PlannerState,
    employeeId: string,
    affectedDates: readonly string[],
): ValidationIssue[] {
    const employee = proposedState.employees.find(({ id }) => id === employeeId);
    if (!employee || employee.allowOvertime) return [];
    const weekStarts = [...new Set(affectedDates.map(getWeekStartDate))].sort();
    return weekStarts.flatMap((weekStart) => {
        const previous = getEmployeeWeeklyOvertimeMinutes(baselineState, employeeId, weekStart);
        const proposed = getEmployeeWeeklyOvertimeMinutes(proposedState, employeeId, weekStart);
        if (proposed <= previous) return [];
        return [overtimeIssue(employee.firstName + " " + employee.lastName, employeeId, weekStart, proposed, false)];
    });
}

function getEmployeeWeeklyOvertimeMinutes(
    state: PlannerState,
    employeeId: string,
    weekStart: string,
): number {
    const employee = state.employees.find(({ id }) => id === employeeId);
    if (!employee) return 0;
    const weekEnd = addDays(weekStart, 6);
    const shifts = state.shifts.filter(({ date }) => date >= weekStart && date <= weekEnd);
    const contribution = getEmployeeContractualContributionMinutes(
        employeeId, shifts, state.breakPolicy,
    );
    const target = getAdjustedWeeklyTargetMinutes(employee, state.vacations, weekStart, weekEnd);
    return Math.max(0, contribution - target);
}

function overtimeIssue(
    name: string,
    employeeId: string,
    weekStart: string,
    overtimeMinutes: number,
    allowOvertime: boolean,
): ValidationIssue {
    return {
        severity: allowOvertime ? "warning" : "error",
        category: "hours",
        message: allowOvertime
            ? `${name} has ${formatDuration(overtimeMinutes)} hours of contractual contribution ` +
                `beyond their weekly contractual target.`
            : `Overtime is disabled for ${name}. Reduce their contractual contribution by ` +
                `${formatDuration(overtimeMinutes)} hours to satisfy their weekly contractual target.`,
        employeeId,
        weekStart,
    };
}

function validateStoreHours(
    state: PlannerState,
    shift: Shift,
    issues: ValidationIssue[],
): void {
    const operating = getOperatingHoursForDate(
        state.storeHours, shift.date, state.operatingExceptions,
    );
    if (!operating) {
        issues.push({
            severity: "error",
            category: "shift",
            message: "The store is closed on this day.",
            employeeId: shift.employeeId,
            date: shift.date,
        });
        return;
    }
    if (timeToMinutes(shift.start) < timeToMinutes(operating.open) ||
        timeToMinutes(shift.end) > timeToMinutes(operating.close)) {
        issues.push({
            severity: "error",
            category: "shift",
            message: `Shift must stay within store hours ${operating.open}–${operating.close}.`,
            employeeId: shift.employeeId,
            date: shift.date,
        });
    }
}

export function validatePlannerState(
    state: PlannerState,
    today = localTodayDateKey(),
): ValidationIssue[] {
    const validationShifts = getSchedulingValidationShifts(state);

    const issues =
        validationShifts.flatMap(
            (shift) =>
                validateShift(
                    state,
                    shift,
                    true,
                    today,
                ),
        );

    validateMaximumDaysPerWeek(
        state,
        issues,
    );

    validateDailySchedulingBoundaries(state, issues, today);

    validateWeeklyTargets(
        state,
        issues,
    );

    validateMonthlyTargets(state, issues);

    validateCoverage(
        state,
        issues,
    );

    return issues;
}

function validateDailyScheduledMaximum(
    state: PlannerState,
    shift: Shift,
    shifts: readonly Shift[],
    issues: ValidationIssue[],
): void {
    const employee = state.employees.find(({ id }) => id === shift.employeeId);
    if (!employee || !exceedsEmployeeDailyScheduledMaximum(
        employee, shifts, shift.date, state.maximumScheduledMinutesPerDay,
    )) return;
    const total = getEmployeeScheduledMinutesForDate(shifts, employee.id, shift.date);
    issues.push({
        severity: "error",
        category: "hours",
        message: `${employeeFullName(employee)} has ${formatDuration(total)} scheduled hours on this day. ` +
            `Maximum is ${formatDuration(getEffectiveMaximumScheduledMinutesPerDay(
                employee, state.maximumScheduledMinutesPerDay,
            ))}.`,
        employeeId: employee.id,
        date: shift.date,
    });
}

function validateDailySchedulingBoundaries(
    state: PlannerState,
    issues: ValidationIssue[],
    today: string,
): void {
    const seen = new Set<string>();
    for (const shift of getSchedulingValidationShifts(state)) {
        const key = `${shift.employeeId}:${shift.date}`;
        if (seen.has(key) || shift.date < today) continue;
        seen.add(key);
        validateDailyScheduledMaximum(state, shift, state.shifts, issues);
        const total = getEmployeeScheduledMinutesForDate(state.shifts, shift.employeeId, shift.date);
        if (total > 0 && total < state.minimumScheduledMinutesPerDay) {
            const employee = state.employees.find(({ id }) => id === shift.employeeId);
            if (!employee) continue;
            issues.push({
                severity: "error",
                category: "hours",
                message: `${employeeFullName(employee)} has ${formatDuration(total)} scheduled hours on this day. ` +
                    `Minimum is ${formatDuration(state.minimumScheduledMinutesPerDay)}.`,
                employeeId: employee.id,
                date: shift.date,
            });
        }
    }
}

function formatDuration(minutes: number): string {
    return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

function validateMonthlyTargets(
    state: PlannerState,
    issues: ValidationIssue[],
): void {
    const monthShifts = getMonthShifts(
        state.shifts, state.selectedYear, state.selectedMonth,
    );
    for (const employee of activeEmployees(state.employees)) {
        const contribution = getEmployeeContractualContributionMinutes(
            employee.id, monthShifts, state.breakPolicy,
        );
        const target = getAdjustedMonthlyTargetMinutes(
            employee, state.vacations, state.selectedYear, state.selectedMonth,
        );
        const difference = contribution - target;
        if (difference === 0) continue;
        const absolute = Math.abs(difference);
        const formatted = `${Math.floor(absolute / 60)}:${String(absolute % 60).padStart(2, "0")}`;
        issues.push({
            severity: "warning",
            category: "hours",
            message: `${employeeFullName(employee)} is ${formatted} ` +
                `${difference < 0 ? "under" : "over"} their adjusted monthly target.`,
            employeeId: employee.id,
        });
    }
}

function validateShiftTime(
    shift: Shift,
    issues: ValidationIssue[],
): void {
    if (
        getShiftDurationMinutes(
            shift,
        ) <= 0
    ) {
        issues.push({
            severity: "error",
            category: "shift",
            message:
                "Shift end time must be after the start time.",
            employeeId:
                shift.employeeId,
            date:
                shift.date,
        });
    }

}

function validateEmployeeAvailability(
    state: PlannerState,
    shift: Shift,
    issues: ValidationIssue[],
    existingShift: boolean,
    today: string,
): void {
    const employee =
        state.employees.find(
            ({ id }) =>
                id ===
                shift.employeeId,
        );

    if (!employee) {
        issues.push({
            severity: "error",
            category: "availability",
            message:
                "Shift references an unknown employee.",
            employeeId:
                shift.employeeId,
            date:
                shift.date,
        });

        return;
    }

    if (employee.status === "inactive") {
        if (!existingShift || shift.date >= today) {
            issues.push({
                severity: existingShift ? "warning" : "error",
                category: "availability",
                message: `${employeeFullName(employee)} is inactive but has a shift on this day.`,
                employeeId: employee.id,
                date: shift.date,
            });
        }
        if (!existingShift) return;
    }

    if (overlapsVacation(state.vacations, employee.id, shift.date, shift.date)) {
        issues.push({
            severity: "error",
            category: "availability",
            message: `${employeeFullName(employee)} is on vacation on this day.`,
            employeeId: employee.id,
            date: shift.date,
        });
    }
    if (overlapsSickness(state.sicknesses, employee.id, shift.date, shift.date)) {
        issues.push({ severity: "error", category: "availability",
            message: `${employeeFullName(employee)} is reported sick on this day.`,
            employeeId: employee.id, date: shift.date });
    }

    const dayOfWeek =
        getDayOfWeek(
            shift.date,
        );

    if (
        !employee.availability.days.includes(
            dayOfWeek,
        )
    ) {
        issues.push({
            severity: "error",
            category: "availability",
            message:
                `${employeeFullName(employee)} is not available on this day.`,
            employeeId:
                employee.id,
            date:
                shift.date,
        });
    }

    const { earliestStart, latestEnd } = legalAvailabilityHours(employee.availability);

    if (
        earliestStart &&
        timeToMinutes(
            shift.start,
        ) <
            timeToMinutes(
                earliestStart,
            )
    ) {
        issues.push({
            severity: "error",
            category: "availability",
            message:
                `${employeeFullName(employee)} cannot start before ${earliestStart}.`,
            employeeId:
                employee.id,
            date:
                shift.date,
        });
    }

    if (
        latestEnd &&
        timeToMinutes(
            shift.end,
        ) >
            timeToMinutes(
                latestEnd,
            )
    ) {
        issues.push({
            severity: "error",
            category: "availability",
            message:
                `${employeeFullName(employee)} cannot work after ${latestEnd}.`,
            employeeId:
                employee.id,
            date:
                shift.date,
        });
    }
}

function validateMaximumDaysPerWeek(
    state: PlannerState,
    issues: ValidationIssue[],
): void {
    const relevantShifts = getSchedulingValidationShifts(state);

    const weeks =
        groupShiftsByWeek(
            relevantShifts,
        );

    for (
        const [
            weekStart,
            weekShifts,
        ] of weeks
    ) {
        for (
            const employee
            of activeEmployees(state.employees)
        ) {
            const daysWorked =
                getEmployeeDaysWorked(
                    employee.id,
                    weekShifts,
                );

            if (
                daysWorked >
                employee.maxDaysPerWeek
            ) {
                issues.push({
                    severity: "error",
                    category: "hours",
                    message:
                        `${employeeFullName(employee)} works ${daysWorked} days ` +
                        `during the week starting ${weekStart}. ` +
                        `Maximum is ${employee.maxDaysPerWeek}.`,
                    employeeId:
                        employee.id,
                    weekStart,
                });
            }
        }
    }
}

function validateWeeklyTargets(
    state: PlannerState,
    issues: ValidationIssue[],
): void {
    const summaries =
        getEmployeeWeekSummaries(
            state,
        );

    for (
        const summary
        of summaries
    ) {
        const employee =
            state.employees.find(
                ({ id }) =>
                    id ===
                    summary.employeeId,
            );

        if (!employee || employee.status === "inactive") {
            continue;
        }

        if (
            summary.differenceMinutes ===
            0
        ) {
            continue;
        }

        const difference =
            Math.abs(
                summary.differenceMinutes,
            );

        const hours =
            Math.floor(
                difference / 60,
            );

        const minutes =
            difference % 60;

        const formattedDifference =
            `${hours}:${String(minutes).padStart(2, "0")}`;

        if (summary.differenceMinutes > 0) {
            issues.push(overtimeIssue(
                employeeFullName(employee), employee.id, summary.weekStart,
                summary.differenceMinutes, employee.allowOvertime,
            ));
            continue;
        }

        if (isSingleDayEmployee(employee.availability.days)) continue;

        issues.push({
            severity: "warning",
            category: "hours",
            message:
                `${employeeFullName(employee)} is ${formattedDifference} under ` +
                `their weekly target for ${summary.weekStart}–${summary.weekEnd}.`,
            employeeId:
                employee.id,
            weekStart: summary.weekStart,
        });
    }
}

function localTodayDateKey(): string {
    const now = new Date();
    return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"),
        String(now.getDate()).padStart(2, "0")].join("-");
}

function validateCoverage(
    state: PlannerState,
    issues: ValidationIssue[],
): void {
    const { start, end } = getSchedulingValidationRange(state);
    const gaps = [];
    for (let date = start; date <= end; date = addDays(date, 1)) {
        gaps.push(...getCoverageGapsForDate(state, date));
    }

    for (
        const gap
        of gaps
    ) {
        issues.push({
            severity: "error",
            category: "coverage",
            message:
                `No store coverage ${gap.start}–${gap.end}.`,
            date:
                gap.date,
        });
    }
}

function groupShiftsByWeek(
    shifts: Shift[],
): Map<string, Shift[]> {
    const weeks =
        new Map<
            string,
            Shift[]
        >();

    for (
        const shift
        of shifts
    ) {
        const weekStart =
            getWeekStartDate(
                shift.date,
            );

        const weekShifts =
            weeks.get(
                weekStart,
            ) ?? [];

        weekShifts.push(
            shift,
        );

        weeks.set(
            weekStart,
            weekShifts,
        );
    }

    return weeks;
}

function getSchedulingValidationRange(state: PlannerState): { start: string; end: string } {
    const weekStarts = getCalendarWeekStartsForMonth(state.selectedYear, state.selectedMonth);
    const start = weekStarts[0]!;
    return { start, end: addDays(weekStarts[weekStarts.length - 1]!, 6) };
}

function getSchedulingValidationShifts(state: PlannerState): Shift[] {
    const { start, end } = getSchedulingValidationRange(state);
    return state.shifts.filter(({ date }) => date >= start && date <= end);
}

function addDays(date: string, amount: number): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
}

function isSingleDayEmployee(
    availableDays: number[],
): boolean {
    return availableDays.length === 1;
}
