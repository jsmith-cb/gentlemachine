import {
    createDateKey,
    getAdjustedMonthlyTargetMinutes,
    getAdjustedWeeklyTargetMinutes,
    getDayOfWeek,
    getShiftDurationMinutes,
    getCalendarWeekStartsForMonth,
    getWeekStartDate,
    minutesToTime,
    timeToMinutes,
} from "./hoursService";
import { getCoverageGapsForDate } from "./coverageService";
import { overlapsVacation } from "./vacationService";
import { activeEmployees } from "./teamService";
import {
    getOpenOperatingDays,
    getOperatingDay,
    getOperatingHoursForDate,
} from "./storeHoursService";
import {
    DEFAULT_SOFT_RULE_SETTINGS,
    getApplicableWeekends,
} from "./softRulesService";
import {
    DEFAULT_MAXIMUM_SCHEDULED_MINUTES_PER_DAY,
    DEFAULT_MINIMUM_SCHEDULED_MINUTES_PER_DAY,
} from "./schedulingPolicyService";
import {
    DEFAULT_BREAK_POLICY,
    getContractualContributionOptions,
    getEmployeeContractualContributionMinutes,
    getShiftContractualContributionMinutes,
} from "./breakPolicyService";
import {
    getEmployeeScheduledMinutesForDate,
    getEffectiveMaximumScheduledMinutesPerDay,
    remainingEmployeeScheduledMinutesForDate,
} from "./shiftRules";

import type {
    Employee,
    BusinessOperatingException,
    EmployeePublicHolidayCredit,
    BusinessCalendarEvent,
    BreakPolicy,
    PlannerState,
    Shift,
    StoreHours,
    SoftRuleSettings,
    SicknessPeriod,
    VacationPeriod,
} from "../types/planning";

export interface GenerationResult {
    shifts: Shift[];
}

export type GenerationFlexibility = "hour-constrained" | "day-constrained" | "general";

const GENERATION_SLOT_MINUTES = 30;

function maxTime(a: string, b: string): string {
    return timeToMinutes(a) >= timeToMinutes(b) ? a : b;
}

function minTime(a: string, b: string): string {
    return timeToMinutes(a) <= timeToMinutes(b) ? a : b;
}

function legalWindow(
    employee: Employee,
    storeHours: StoreHours,
    date: string,
    operatingExceptions: readonly BusinessOperatingException[] = [],
): { start: string; end: string } | null {
    const operating = getOperatingHoursForDate(storeHours, date, operatingExceptions);
    if (!operating) return null;
    const { earliestStart, latestEnd } = employee.availability;
    return {
        start: earliestStart ? maxTime(earliestStart, operating.open) : operating.open,
        end: latestEnd ? minTime(latestEnd, operating.close) : operating.close,
    };
}

function preferredWindow(
    employee: Employee,
    day: number,
    legal: { start: string; end: string },
): { start: string; end: string } | null {
    const preferred = employee.availability.dayHours?.[day];
    if (!preferred?.earliestStart && !preferred?.latestEnd) return null;
    const start = preferred.earliestStart
        ? maxTime(preferred.earliestStart, legal.start)
        : legal.start;
    const end = preferred.latestEnd
        ? minTime(preferred.latestEnd, legal.end)
        : legal.end;
    return timeToMinutes(start) < timeToMinutes(end) ? { start, end } : null;
}

export function classifyGenerationFlexibility(
    employee: Employee,
    storeHours: StoreHours,
): GenerationFlexibility {
    const hourConstrained = getOpenOperatingDays(storeHours).some((dayOfWeek) => {
        const operatingDay = getOperatingDay(storeHours, dayOfWeek);
        if (!operatingDay?.isOpen) return false;
        const start = employee.availability.earliestStart
            ? maxTime(employee.availability.earliestStart, operatingDay.openTime)
            : operatingDay.openTime;
        const end = employee.availability.latestEnd
            ? minTime(employee.availability.latestEnd, operatingDay.closeTime)
            : operatingDay.closeTime;
        return start !== operatingDay.openTime || end !== operatingDay.closeTime;
    });
    if (hourConstrained) return "hour-constrained";

    const availableDays = new Set(employee.availability.days);
    if (getOpenOperatingDays(storeHours).some((day) => !availableDays.has(day))) return "day-constrained";
    return "general";
}

const FLEXIBILITY_RANK: Record<GenerationFlexibility, number> = {
    "hour-constrained": 0,
    "day-constrained": 1,
    general: 2,
};

export function orderEmployeesForGeneration(
    employees: Employee[],
    storeHours: StoreHours,
): Employee[] {
    return [...employees].sort((a, b) => {
        const rank = FLEXIBILITY_RANK[classifyGenerationFlexibility(a, storeHours)] -
            FLEXIBILITY_RANK[classifyGenerationFlexibility(b, storeHours)];
        return rank || a.id.localeCompare(b.id);
    });
}

let shiftIdCounter = 0;

export function resetShiftIdCounter(): void {
    shiftIdCounter = 0;
}

function nextShiftId(year: number, month: number): string {
    shiftIdCounter += 1;
    return `generated-shift-${year}-${String(month).padStart(2, "0")}-${shiftIdCounter}`;
}

function nextWeeklyShiftId(weekStart: string): string {
    shiftIdCounter += 1;
    return `generated-shift-${weekStart}-${shiftIdCounter}`;
}

function addDays(date: string, amount: number): string {
    const [year, month, day] = date.split("-").map(Number);
    const value = new Date(Date.UTC(year, month - 1, day + amount));
    return createDateKey(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
}

function roundUpToSlot(minutes: number): number {
    return Math.ceil(minutes / GENERATION_SLOT_MINUTES) * GENERATION_SLOT_MINUTES;
}

function roundDownToSlot(minutes: number): number {
    return Math.floor(minutes / GENERATION_SLOT_MINUTES) * GENERATION_SLOT_MINUTES;
}

function generatedForEmployeeInWeek(
    generated: Shift[],
    employeeId: string,
    weekStart: string,
): Shift[] {
    return generated.filter(
        (shift) => shift.employeeId === employeeId && getWeekStartDate(shift.date) === weekStart,
    );
}

function generatedForEmployeeInMonth(
    shifts: readonly Shift[],
    employeeId: string,
    year: number,
    month: number,
): Shift[] {
    const prefix = `${year}-${String(month).padStart(2, "0")}-`;
    return shifts.filter(
        (shift) => shift.employeeId === employeeId && shift.date.startsWith(prefix),
    );
}

function usableDatesRemaining(
    employee: Employee,
    vacations: VacationPeriod[],
    dates: string[],
    fromDate: string,
    daysAlreadyWorked: number,
): number {
    const availableDates = dates.filter((date) =>
        date >= fromDate &&
        employee.availability.days.includes(getDayOfWeek(date)) &&
        !overlapsVacation(vacations, employee.id, date, date),
    ).length;
    return Math.min(availableDates, Math.max(0, employee.maxDaysPerWeek - daysAlreadyWorked));
}

function overlapMinutes(
    start: number,
    end: number,
    gaps: Array<{ start: string; end: string }>,
): number {
    return gaps.reduce((total, gap) => total + Math.max(
        0,
        Math.min(end, timeToMinutes(gap.end)) - Math.max(start, timeToMinutes(gap.start)),
    ), 0);
}

function intervalOverlapMinutes(
    start: number,
    end: number,
    interval: { start: string; end: string } | null,
): number {
    if (!interval) return 0;
    return Math.max(
        0,
        Math.min(end, timeToMinutes(interval.end)) - Math.max(start, timeToMinutes(interval.start)),
    );
}

interface ShiftCandidate {
    employee: Employee;
    shift: Shift;
    coverageMinutes: number;
    remainingRatio: number;
    legalStart: number;
    legalEnd: number;
    softRuleProtected?: boolean;
}

function protectedWeekendDates(
    employees: Employee[],
    vacations: VacationPeriod[],
    storeHours: StoreHours,
    year: number,
    month: number,
    settings: SoftRuleSettings,
    operatingExceptions: readonly BusinessOperatingException[] = [],
): Map<string, Set<string>> {
    const protectedDates = new Map<string, Set<string>>();
    if (!settings.oneWeekendOffPerMonth) return protectedDates;

    [...employees].sort((left, right) => left.id.localeCompare(right.id))
        .forEach((employee, index) => {
            const weekends = getApplicableWeekends(
                employee, vacations, storeHours, year, month,
                operatingExceptions,
            );
            const selected = weekends[index % Math.max(weekends.length, 1)];
            if (selected) protectedDates.set(employee.id, new Set(selected.dates));
        });
    return protectedDates;
}

function bestShiftForEmployee(
    employee: Employee,
    date: string,
    storeHours: StoreHours,
    gaps: Array<{ start: string; end: string }>,
    remainingWeeklyMinutes: number,
    remainingUsableDates: number,
    minimumScheduledMinutesPerDay: number,
    maximumScheduledMinutesPerDay: number,
    breakPolicy: BreakPolicy,
    remainingScheduledCapacityMinutes = Number.POSITIVE_INFINITY,
    operatingExceptions: readonly BusinessOperatingException[] = [],
): ShiftCandidate | null {
    const window = legalWindow(employee, storeHours, date, operatingExceptions);
    if (!window) return null;
    const windowStart = roundUpToSlot(timeToMinutes(window.start));
    const windowEnd = roundDownToSlot(timeToMinutes(window.end));
    const maximumCandidateMinutes = Math.min(
        windowEnd - windowStart,
        maximumScheduledMinutesPerDay,
        remainingScheduledCapacityMinutes,
    );
    const contributions = getContractualContributionOptions(
        maximumCandidateMinutes, breakPolicy,
        minimumScheduledMinutesPerDay, GENERATION_SLOT_MINUTES,
    ).filter((contribution) => contribution <= remainingWeeklyMinutes);
    if (remainingUsableDates === 0 || contributions.length === 0) return null;
    const minimumContribution = contributions[0]!;

    const plannedSlots = Math.min(
        remainingUsableDates,
        Math.floor(remainingWeeklyMinutes / Math.max(minimumContribution, 1)),
    );
    if (plannedSlots === 0) return null;

    const dailyContributionBudget = Math.min(
        remainingWeeklyMinutes,
        Math.ceil(remainingWeeklyMinutes / plannedSlots / GENERATION_SLOT_MINUTES) *
            GENERATION_SLOT_MINUTES,
    );
    let best: Shift | null = null;
    let bestCoverage = 0;
    let bestPreferred = 0;
    let bestScheduled = 0;
    const preferred = preferredWindow(employee, getDayOfWeek(date), window);
    const operating = getOperatingHoursForDate(storeHours, date, operatingExceptions)!;
    const placeLater = timeToMinutes(gaps[0]?.start ?? operating.open) >
        timeToMinutes(operating.open);

    for (let start = windowStart; start < windowEnd; start += GENERATION_SLOT_MINUTES) {
        for (
            let end = start + minimumScheduledMinutesPerDay;
            end <= Math.min(windowEnd, start + maximumScheduledMinutesPerDay);
            end += GENERATION_SLOT_MINUTES
        ) {
            const candidate: Shift = {
                id: "candidate",
                employeeId: employee.id,
                date,
                start: minutesToTime(start),
                end: minutesToTime(end),
            };
            const scheduled = getShiftDurationMinutes(candidate);
            if (scheduled > remainingScheduledCapacityMinutes) continue;
            const contribution = getShiftContractualContributionMinutes(candidate, breakPolicy);
            if (contribution > dailyContributionBudget || contribution > remainingWeeklyMinutes) continue;
            const coverage = overlapMinutes(start, end, gaps);
            const preferredMinutes = intervalOverlapMinutes(start, end, preferred);
            if (coverage > bestCoverage ||
                (coverage === bestCoverage && preferredMinutes > bestPreferred) ||
                (coverage === bestCoverage && preferredMinutes === bestPreferred && scheduled > bestScheduled) ||
                (coverage === bestCoverage && preferredMinutes === bestPreferred &&
                    scheduled === bestScheduled && best && (placeLater
                    ? start > timeToMinutes(best.start)
                    : start < timeToMinutes(best.start)))) {
                best = candidate;
                bestCoverage = coverage;
                bestPreferred = preferredMinutes;
                bestScheduled = scheduled;
            }
        }
    }

    if (!best || bestCoverage === 0) return null;
    return {
        employee,
        shift: best,
        coverageMinutes: bestCoverage,
        remainingRatio: remainingWeeklyMinutes / Math.max(employee.weeklyTargetMinutes, 1),
        legalStart: windowStart,
        legalEnd: windowEnd,
    };
}

function extendShiftForSmallCoverageGap(
    active: Employee[],
    vacations: VacationPeriod[],
    storeHours: StoreHours,
    generated: Shift[],
    existingShifts: readonly Shift[],
    date: string,
    weekStart: string,
    weeklyTargets: Map<string, number>,
    year: number,
    month: number,
    monthlyTargets: Map<string, number>,
    gaps: Array<{ start: string; end: string }>,
    minimumScheduledMinutesPerDay: number,
    maximumScheduledMinutesPerDay: number,
    breakPolicy: BreakPolicy,
    operatingExceptions: readonly BusinessOperatingException[] = [],
): boolean {
    for (const gap of gaps) {
        const gapStart = timeToMinutes(gap.start);
        const gapEnd = timeToMinutes(gap.end);
        if (gapEnd - gapStart >= minimumScheduledMinutesPerDay) continue;

        const candidates = generated.flatMap((shift, index) => {
            if (shift.date !== date ||
                (timeToMinutes(shift.end) !== gapStart && timeToMinutes(shift.start) !== gapEnd)) {
                return [];
            }
            const employee = active.find(({ id }) => id === shift.employeeId);
            if (!employee || overlapsVacation(vacations, employee.id, date, date)) return [];
            const legal = legalWindow(employee, storeHours, date, operatingExceptions);
            if (!legal) return [];
            const extended: Shift = timeToMinutes(shift.end) === gapStart
                ? { ...shift, end: gap.end }
                : { ...shift, start: gap.start };
            if (timeToMinutes(extended.start) < timeToMinutes(legal.start) ||
                timeToMinutes(extended.end) > timeToMinutes(legal.end) ||
                getShiftDurationMinutes(extended) > getEffectiveMaximumScheduledMinutesPerDay(
                    employee, maximumScheduledMinutesPerDay,
                )) return [];

            const employeeWeek = generatedForEmployeeInWeek(
                [...existingShifts, ...generated], employee.id, weekStart,
            );
            const contribution = getEmployeeContractualContributionMinutes(
                employee.id, employeeWeek, breakPolicy,
            );
            const proposed = contribution - getShiftContractualContributionMinutes(shift, breakPolicy) +
                getShiftContractualContributionMinutes(extended, breakPolicy);
            const target = weeklyTargets.get(employee.id) ?? 0;
            const employeeMonth = generatedForEmployeeInMonth(
                [...existingShifts, ...generated], employee.id, year, month,
            );
            const monthContribution = getEmployeeContractualContributionMinutes(
                employee.id, employeeMonth, breakPolicy,
            );
            const proposedMonth = monthContribution -
                getShiftContractualContributionMinutes(shift, breakPolicy) +
                getShiftContractualContributionMinutes(extended, breakPolicy);
            const monthlyTarget = monthlyTargets.get(employee.id) ?? 0;
            const proposedDay = getEmployeeScheduledMinutesForDate(
                [...existingShifts, ...generated], employee.id, date,
            ) - getShiftDurationMinutes(shift) + getShiftDurationMinutes(extended);
            // Generated schedules may leave coverage unresolved, but they must
            // not create overtime above either vacation-adjusted target.
            if (proposed > target || proposedMonth > monthlyTarget ||
                proposedDay > getEffectiveMaximumScheduledMinutesPerDay(
                    employee, maximumScheduledMinutesPerDay,
                )) return [];

            return [{
                index,
                extended,
                overage: Math.max(0, proposed - target),
                flexibility: FLEXIBILITY_RANK[classifyGenerationFlexibility(employee, storeHours)],
                employeeId: employee.id,
            }];
        }).sort((left, right) =>
            left.overage - right.overage ||
            left.flexibility - right.flexibility ||
            left.employeeId.localeCompare(right.employeeId),
        );

        const selected = candidates[0];
        if (selected) {
            generated[selected.index] = selected.extended;
            return true;
        }
    }
    return false;
}

function compareCoverageCandidates(
    left: ShiftCandidate,
    right: ShiftCandidate,
    gaps: Array<{ start: string; end: string }>,
    storeHours: StoreHours,
    operatingExceptions: readonly BusinessOperatingException[] = [],
): number {
    if (Boolean(left.softRuleProtected) !== Boolean(right.softRuleProtected)) {
        return left.softRuleProtected ? 1 : -1;
    }
    const operating = getOperatingHoursForDate(
        storeHours, left.shift.date, operatingExceptions,
    );
    if (!operating) return 0;
    const focus = timeToMinutes(gaps[0]?.start ?? operating.open);
    const leftReachesFocus = left.legalStart <= focus;
    const rightReachesFocus = right.legalStart <= focus;
    if (leftReachesFocus !== rightReachesFocus) return leftReachesFocus ? -1 : 1;

    if (focus === timeToMinutes(operating.open)) {
        const earlierEnd = left.legalEnd - right.legalEnd;
        if (earlierEnd !== 0) return earlierEnd;
    } else {
        const laterStart = right.legalStart - left.legalStart;
        if (laterStart !== 0) return laterStart;
    }

    const flexibility = FLEXIBILITY_RANK[
        classifyGenerationFlexibility(left.employee, storeHours)
    ] - FLEXIBILITY_RANK[
        classifyGenerationFlexibility(right.employee, storeHours)
    ];
    return flexibility ||
        right.remainingRatio - left.remainingRatio ||
        right.coverageMinutes - left.coverageMinutes ||
        left.employee.id.localeCompare(right.employee.id);
}

function coverageGaps(
    employees: Employee[],
    vacations: VacationPeriod[],
    storeHours: StoreHours,
    shifts: Shift[],
    date: string,
    year: number,
    month: number,
    minimumScheduledMinutesPerDay: number,
    maximumScheduledMinutesPerDay: number,
    operatingExceptions: readonly BusinessOperatingException[] = [],
): Array<{ start: string; end: string }> {
    const state: PlannerState = {
        selectedYear: year,
        selectedMonth: month,
        storeHours,
        softRules: DEFAULT_SOFT_RULE_SETTINGS,
        minimumScheduledMinutesPerDay,
        maximumScheduledMinutesPerDay,
        breakPolicy: DEFAULT_BREAK_POLICY,
        employees,
        shifts,
        vacations,
        sicknesses: [],
        calendarEvents: [],
        publicHolidayCredits: [],
        operatingExceptions: [...operatingExceptions],
    };
    return getCoverageGapsForDate(state, date);
}

export function findContractExtensionCandidate(
    employee: Employee,
    storeHours: StoreHours,
    shift: Shift,
    remainingTargetMinutes: number,
    maximumScheduledMinutesPerDay = DEFAULT_MAXIMUM_SCHEDULED_MINUTES_PER_DAY,
    breakPolicy: BreakPolicy = DEFAULT_BREAK_POLICY,
    remainingScheduledCapacityMinutes = Number.POSITIVE_INFINITY,
    operatingExceptions: readonly BusinessOperatingException[] = [],
): Shift | null {
    if (remainingTargetMinutes <= 0) return null;

    const legal = legalWindow(employee, storeHours, shift.date, operatingExceptions);
    if (!legal) return null;
    const legalStart = roundUpToSlot(timeToMinutes(legal.start));
    const legalEnd = roundDownToSlot(timeToMinutes(legal.end));
    const preferred = preferredWindow(employee, getDayOfWeek(shift.date), legal);
    const originalContribution = getShiftContractualContributionMinutes(shift, breakPolicy);
    let best: { shift: Shift; addedContribution: number; preferred: number } | null = null;

    for (
        let start = timeToMinutes(shift.start);
        start >= legalStart;
        start -= GENERATION_SLOT_MINUTES
    ) {
        for (
            let end = timeToMinutes(shift.end);
            end <= legalEnd;
            end += GENERATION_SLOT_MINUTES
        ) {
            const candidate: Shift = {
                ...shift,
                start: minutesToTime(start),
                end: minutesToTime(end),
            };
            const addedScheduled = getShiftDurationMinutes(candidate) - getShiftDurationMinutes(shift);
            if (getShiftDurationMinutes(candidate) > maximumScheduledMinutesPerDay ||
                addedScheduled > remainingScheduledCapacityMinutes) continue;
            const addedContribution = getShiftContractualContributionMinutes(candidate, breakPolicy) -
                originalContribution;
            if (addedContribution <= 0 || addedContribution > remainingTargetMinutes) continue;
            const preferredMinutes = intervalOverlapMinutes(start, end, preferred);
            if (!best || addedContribution > best.addedContribution ||
                (addedContribution === best.addedContribution && preferredMinutes > best.preferred) ||
                (addedContribution === best.addedContribution && preferredMinutes === best.preferred &&
                    start < timeToMinutes(best.shift.start))) {
                best = { shift: candidate, addedContribution, preferred: preferredMinutes };
            }
        }
    }

    return best?.shift ?? null;
}

function extendGeneratedShiftTowardTarget(
    employee: Employee,
    storeHours: StoreHours,
    generated: Shift[],
    existingShifts: readonly Shift[],
    weekStart: string,
    remainingTargetMinutes: number,
    maximumScheduledMinutesPerDay: number,
    breakPolicy: BreakPolicy,
    operatingExceptions: readonly BusinessOperatingException[] = [],
): boolean {
    if (remainingTargetMinutes <= 0) return false;

    let best: { index: number; shift: Shift; addedContribution: number; preferred: number } | null = null;
    for (let index = 0; index < generated.length; index += 1) {
        const shift = generated[index];
        if (!shift) continue;
        if (shift.employeeId !== employee.id || getWeekStartDate(shift.date) !== weekStart) continue;
        const legal = legalWindow(employee, storeHours, shift.date, operatingExceptions);
        if (!legal) continue;
        const preferred = preferredWindow(employee, getDayOfWeek(shift.date), legal);
        const candidate = findContractExtensionCandidate(
            employee, storeHours, shift, remainingTargetMinutes,
            getEffectiveMaximumScheduledMinutesPerDay(employee, maximumScheduledMinutesPerDay),
            breakPolicy,
            remainingEmployeeScheduledMinutesForDate(
                employee, [...existingShifts, ...generated], shift.date,
                maximumScheduledMinutesPerDay,
            ),
            operatingExceptions,
        );
        if (!candidate) continue;
        const addedContribution = getShiftContractualContributionMinutes(candidate, breakPolicy) -
            getShiftContractualContributionMinutes(shift, breakPolicy);
        const preferredMinutes = intervalOverlapMinutes(
            timeToMinutes(candidate.start), timeToMinutes(candidate.end), preferred,
        );
        if (!best || addedContribution > best.addedContribution ||
            (addedContribution === best.addedContribution && preferredMinutes > best.preferred) ||
            (addedContribution === best.addedContribution && preferredMinutes === best.preferred &&
                timeToMinutes(candidate.start) < timeToMinutes(best.shift.start))) {
            best = { index, shift: candidate, addedContribution, preferred: preferredMinutes };
        }
    }

    if (!best) return false;
    generated[best.index] = best.shift;
    return true;
}

function fulfillWeeklyTargets(
    active: Employee[],
    vacations: VacationPeriod[],
    storeHours: StoreHours,
    generated: Shift[],
    existingShifts: readonly Shift[],
    dates: string[],
    weekStart: string,
    weeklyTargets: Map<string, number>,
    year: number,
    month: number,
    monthlyTargets: Map<string, number>,
    protectedDates: Map<string, Set<string>>,
    minimumScheduledMinutesPerDay: number,
    maximumScheduledMinutesPerDay: number,
    breakPolicy: BreakPolicy,
    nextGeneratedShiftId: (date: string) => string,
    operatingExceptions: readonly BusinessOperatingException[] = [],
): void {
    const ordered = [...active].sort((left, right) => {
        const flexibility = FLEXIBILITY_RANK[classifyGenerationFlexibility(left, storeHours)] -
            FLEXIBILITY_RANK[classifyGenerationFlexibility(right, storeHours)];
        const allShifts = [...existingShifts, ...generated];
        const leftScheduled = getEmployeeContractualContributionMinutes(
            left.id, generatedForEmployeeInWeek(allShifts, left.id, weekStart), breakPolicy,
        );
        const rightScheduled = getEmployeeContractualContributionMinutes(
            right.id, generatedForEmployeeInWeek(allShifts, right.id, weekStart), breakPolicy,
        );
        const leftDeficit = (weeklyTargets.get(left.id) ?? 0) - leftScheduled;
        const rightDeficit = (weeklyTargets.get(right.id) ?? 0) - rightScheduled;
        return flexibility || rightDeficit - leftDeficit || left.id.localeCompare(right.id);
    });

    for (const employee of ordered) {
        while (true) {
            const allShifts = [...existingShifts, ...generated];
            const employeeWeek = generatedForEmployeeInWeek(allShifts, employee.id, weekStart);
            const scheduled = getEmployeeContractualContributionMinutes(
                employee.id, employeeWeek, breakPolicy,
            );
            const employeeMonth = generatedForEmployeeInMonth(
                allShifts, employee.id, year, month,
            );
            const scheduledMonth = getEmployeeContractualContributionMinutes(
                employee.id, employeeMonth, breakPolicy,
            );
            const remaining = Math.min(
                (weeklyTargets.get(employee.id) ?? 0) - scheduled,
                (monthlyTargets.get(employee.id) ?? 0) - scheduledMonth,
            );
            if (remaining <= 0) break;

            if (extendGeneratedShiftTowardTarget(
                employee, storeHours, generated, existingShifts, weekStart, remaining,
                maximumScheduledMinutesPerDay,
                breakPolicy,
                operatingExceptions,
            )) continue;

            const daysWorked = new Set(employeeWeek.map((shift) => shift.date)).size;
            if (daysWorked >= employee.maxDaysPerWeek) break;
            const availableDates = dates.filter((date) =>
                employee.availability.days.includes(getDayOfWeek(date)) &&
                !overlapsVacation(vacations, employee.id, date, date) &&
                !allShifts.some((shift) => shift.employeeId === employee.id && shift.date === date),
            ).sort((left, right) => {
                const protectedForEmployee = protectedDates.get(employee.id);
                const protectedDifference = Number(protectedForEmployee?.has(left) ?? false) -
                    Number(protectedForEmployee?.has(right) ?? false);
                if (protectedDifference !== 0) return protectedDifference;

                const contributionForDate = (date: string) => allShifts
                    .filter((shift) => shift.date === date)
                    .reduce((total, shift) =>
                        total + getShiftContractualContributionMinutes(shift, breakPolicy), 0);
                const contributionDifference = contributionForDate(left) - contributionForDate(right);
                if (contributionDifference !== 0) return contributionDifference;

                const preferredFit = (date: string) => {
                    const legal = legalWindow(employee, storeHours, date, operatingExceptions);
                    if (!legal) return 0;
                    const preferred = preferredWindow(employee, getDayOfWeek(date), legal);
                    return preferred
                        ? timeToMinutes(preferred.end) - timeToMinutes(preferred.start)
                        : 0;
                };
                return preferredFit(right) - preferredFit(left) || left.localeCompare(right);
            });
            const feasibleDates = availableDates.filter((date) => {
                const operating = getOperatingHoursForDate(storeHours, date, operatingExceptions);
                if (!operating) return false;
                return bestShiftForEmployee(
                    employee,
                    date,
                    storeHours,
                    [{ start: operating.open, end: operating.close }],
                    remaining,
                    1,
                    minimumScheduledMinutesPerDay,
                    getEffectiveMaximumScheduledMinutesPerDay(employee, maximumScheduledMinutesPerDay),
                    breakPolicy,
                    remainingEmployeeScheduledMinutesForDate(
                        employee, allShifts, date, maximumScheduledMinutesPerDay,
                    ),
                    operatingExceptions,
                ) !== null;
            });
            let selectedCandidate: ShiftCandidate | null = null;
            let selectedDate: string | null = null;
            for (const date of feasibleDates) {
                const operating = getOperatingHoursForDate(storeHours, date, operatingExceptions);
                if (!operating) continue;
                const candidate = bestShiftForEmployee(
                    employee,
                    date,
                    storeHours,
                    [{ start: operating.open, end: operating.close }],
                    remaining,
                    Math.min(feasibleDates.length, employee.maxDaysPerWeek - daysWorked),
                    minimumScheduledMinutesPerDay,
                    getEffectiveMaximumScheduledMinutesPerDay(employee, maximumScheduledMinutesPerDay),
                    breakPolicy,
                    remainingEmployeeScheduledMinutesForDate(
                        employee, allShifts, date, maximumScheduledMinutesPerDay,
                    ),
                    operatingExceptions,
                );
                if (!candidate) continue;
                selectedCandidate = candidate;
                selectedDate = date;
                break;
            }
            if (!selectedCandidate || !selectedDate) break;
            generated.push({ ...selectedCandidate.shift, id: nextGeneratedShiftId(selectedDate) });
        }
    }
}

export function generateShifts(
    employees: Employee[],
    vacations: VacationPeriod[],
    storeHours: StoreHours,
    year: number,
    month: number,
    existingShifts: readonly Shift[],
    softRules: SoftRuleSettings = DEFAULT_SOFT_RULE_SETTINGS,
    sicknesses: readonly SicknessPeriod[] = [],
    minimumScheduledMinutesPerDay = DEFAULT_MINIMUM_SCHEDULED_MINUTES_PER_DAY,
    maximumScheduledMinutesPerDay = DEFAULT_MAXIMUM_SCHEDULED_MINUTES_PER_DAY,
    breakPolicy: BreakPolicy = DEFAULT_BREAK_POLICY,
    operatingExceptions: readonly BusinessOperatingException[] = [],
    _calendarEvents: readonly BusinessCalendarEvent[] = [],
    publicHolidayCredits: readonly EmployeePublicHolidayCredit[] = [],
): GenerationResult {
    resetShiftIdCounter();

    const active = activeEmployees(employees);
    const blockedPeriods = [...vacations, ...sicknesses];
    const generated: Shift[] = [];
    const protectedDates = protectedWeekendDates(
        active, blockedPeriods, storeHours, year, month, softRules,
        operatingExceptions,
    );
    const monthlyTargets = new Map(active.map((employee) => {
        const credits = publicHolidayCredits.filter((credit) => credit.employeeId === employee.id &&
            credit.date.startsWith(`${year}-${String(month).padStart(2, "0")}-`));
        const positiveDates = new Set(credits.filter(({ creditMinutes }) => (creditMinutes ?? 0) > 0)
            .map(({ date }) => date));
        return [employee.id, Math.max(0,
            getAdjustedMonthlyTargetMinutes(employee, vacations, year, month, positiveDates) -
            credits.reduce((total, credit) => total + (credit.creditMinutes ?? 0), 0))] as const;
    }));

    for (const weekStart of getCalendarWeekStartsForMonth(year, month)) {
        const weekEnd = addDays(weekStart, 6);
        if (publicHolidayCredits.some((credit) => credit.creditMinutes === null &&
            active.some(({ id }) => id === credit.employeeId) &&
            credit.date >= weekStart && credit.date <= weekEnd)) continue;
        const dates = Array.from({ length: 7 }, (_, offset) => addDays(weekStart, offset))
            .filter((date) => date.slice(0, 7) === `${year}-${String(month).padStart(2, "0")}` &&
                getOperatingHoursForDate(storeHours, date, operatingExceptions));
        const weeklyTargets = new Map(active.map((employee) => {
            const credits = publicHolidayCredits.filter((credit) => credit.employeeId === employee.id &&
                credit.date >= weekStart && credit.date <= weekEnd);
            const positiveDates = new Set(credits.filter(({ creditMinutes }) => (creditMinutes ?? 0) > 0)
                .map(({ date }) => date));
            return [employee.id, Math.max(0,
                getAdjustedWeeklyTargetMinutes(employee, vacations, weekStart, weekEnd, positiveDates) -
                credits.reduce((total, credit) => total + (credit.creditMinutes ?? 0), 0))] as const;
        }));

        for (const date of dates) {
            const dayOfWeek = getDayOfWeek(date);
            while (true) {
                const allShifts = [...existingShifts, ...generated];
                const gaps = coverageGaps(
                    active, blockedPeriods, storeHours, allShifts, date, year, month,
                    minimumScheduledMinutesPerDay, maximumScheduledMinutesPerDay,
                    operatingExceptions,
                );
                if (gaps.length === 0) break;
                if (extendShiftForSmallCoverageGap(
                    active,
                    blockedPeriods,
                    storeHours,
                    generated,
                    existingShifts,
                    date,
                    weekStart,
                    weeklyTargets,
                    year,
                    month,
                    monthlyTargets,
                    gaps,
                    minimumScheduledMinutesPerDay,
                    maximumScheduledMinutesPerDay,
                    breakPolicy,
                    operatingExceptions,
                )) continue;

                const candidates = active.flatMap((employee): ShiftCandidate[] => {
                    if (!employee.availability.days.includes(dayOfWeek) ||
                        overlapsVacation(blockedPeriods, employee.id, date, date) ||
                        allShifts.some((shift) => shift.employeeId === employee.id && shift.date === date)) {
                        return [];
                    }
                    const employeeWeek = generatedForEmployeeInWeek(allShifts, employee.id, weekStart);
                    const daysWorked = new Set(employeeWeek.map((shift) => shift.date)).size;
                    if (daysWorked >= employee.maxDaysPerWeek) return [];
                    const weeklyTarget = weeklyTargets.get(employee.id) ?? 0;
                    const scheduled = getEmployeeContractualContributionMinutes(
                        employee.id, employeeWeek, breakPolicy,
                    );
                    const employeeMonth = generatedForEmployeeInMonth(
                        allShifts, employee.id, year, month,
                    );
                    const scheduledMonth = getEmployeeContractualContributionMinutes(
                        employee.id, employeeMonth, breakPolicy,
                    );
                    const remaining = Math.min(
                        weeklyTarget - scheduled,
                        (monthlyTargets.get(employee.id) ?? 0) - scheduledMonth,
                    );
                    const remainingDates = usableDatesRemaining(
                        employee, blockedPeriods, dates, date, daysWorked,
                    );
                    const candidate = bestShiftForEmployee(
                        employee,
                        date,
                        storeHours,
                        gaps,
                        remaining,
                        remainingDates,
                        minimumScheduledMinutesPerDay,
                        getEffectiveMaximumScheduledMinutesPerDay(
                            employee, maximumScheduledMinutesPerDay,
                        ),
                        breakPolicy,
                        remainingEmployeeScheduledMinutesForDate(
                            employee, allShifts, date, maximumScheduledMinutesPerDay,
                        ),
                        operatingExceptions,
                    );
                    return candidate ? [{
                        ...candidate,
                        softRuleProtected: protectedDates.get(employee.id)?.has(date) ?? false,
                    }] : [];
                }).sort((left, right) =>
                    compareCoverageCandidates(left, right, gaps, storeHours, operatingExceptions),
                );

                const selected = candidates[0];
                if (!selected) break;
                generated.push({
                    ...selected.shift,
                    id: nextShiftId(year, month),
                });
            }
        }

        fulfillWeeklyTargets(
            active,
            blockedPeriods,
            storeHours,
            generated,
            existingShifts,
            dates,
            weekStart,
            weeklyTargets,
            year,
            month,
            monthlyTargets,
            protectedDates,
            minimumScheduledMinutesPerDay,
            maximumScheduledMinutesPerDay,
            breakPolicy,
            (date) => nextShiftId(Number(date.slice(0, 4)), Number(date.slice(5, 7))),
            operatingExceptions,
        );
    }

    return { shifts: generated };
}

/** Generate one complete Monday–Sunday scheduling week, including cross-month dates. */
export function generateShiftsForWeek(
    employees: Employee[],
    vacations: VacationPeriod[],
    storeHours: StoreHours,
    weekStart: string,
    existingShifts: readonly Shift[],
    softRules: SoftRuleSettings = DEFAULT_SOFT_RULE_SETTINGS,
    sicknesses: readonly SicknessPeriod[] = [],
    minimumScheduledMinutesPerDay = DEFAULT_MINIMUM_SCHEDULED_MINUTES_PER_DAY,
    maximumScheduledMinutesPerDay = DEFAULT_MAXIMUM_SCHEDULED_MINUTES_PER_DAY,
    breakPolicy: BreakPolicy = DEFAULT_BREAK_POLICY,
    operatingExceptions: readonly BusinessOperatingException[] = [],
    publicHolidayCredits: readonly EmployeePublicHolidayCredit[] = [],
): GenerationResult {
    resetShiftIdCounter();
    const active = activeEmployees(employees);
    const blockedPeriods = [...vacations, ...sicknesses];
    const generated: Shift[] = [];
    const dates = Array.from({ length: 7 }, (_, offset) => addDays(weekStart, offset))
        .filter((date) => getOperatingHoursForDate(storeHours, date, operatingExceptions));
    if (dates.length === 0) return { shifts: [] };
    const weekEnd = addDays(weekStart, 6);
    if (publicHolidayCredits.some((credit) => credit.creditMinutes === null &&
        active.some(({ id }) => id === credit.employeeId) &&
        credit.date >= weekStart && credit.date <= weekEnd)) return { shifts: [] };
    const weeklyTargets = new Map(active.map((employee) => {
        const credits = publicHolidayCredits.filter((credit) => credit.employeeId === employee.id &&
            credit.date >= weekStart && credit.date <= weekEnd);
        const positiveDates = new Set(credits.filter(({ creditMinutes }) => (creditMinutes ?? 0) > 0)
            .map(({ date }) => date));
        return [employee.id, Math.max(0,
            getAdjustedWeeklyTargetMinutes(employee, vacations, weekStart, weekEnd, positiveDates) -
            credits.reduce((total, credit) => total + (credit.creditMinutes ?? 0), 0))] as const;
    }));
    // Weekly generation is governed by the weekly target. Monthly totals remain
    // guidance and must not silently cap an otherwise valid selected week.
    const monthlyTargets = new Map(active.map((employee) => [employee.id, Number.POSITIVE_INFINITY]));
    const protectedDates = new Map<string, Set<string>>();
    for (const period of new Set(dates.map((date) => date.slice(0, 7)))) {
        const [year, month] = period.split("-").map(Number);
        for (const [employeeId, protectedForMonth] of protectedWeekendDates(
            active, blockedPeriods, storeHours, year, month, softRules,
            operatingExceptions,
        )) {
            const protectedForEmployee = protectedDates.get(employeeId) ?? new Set<string>();
            protectedForMonth.forEach((date) => protectedForEmployee.add(date));
            protectedDates.set(employeeId, protectedForEmployee);
        }
    }
    const contextYear = Number(weekStart.slice(0, 4));
    const contextMonth = Number(weekStart.slice(5, 7));

    for (const date of dates) {
        const dayOfWeek = getDayOfWeek(date);
        while (true) {
            const allShifts = [...existingShifts, ...generated];
            const gaps = coverageGaps(
                active, blockedPeriods, storeHours, allShifts, date, contextYear, contextMonth,
                minimumScheduledMinutesPerDay, maximumScheduledMinutesPerDay,
                operatingExceptions,
            );
            if (gaps.length === 0) break;
            if (extendShiftForSmallCoverageGap(
                active, blockedPeriods, storeHours, generated, existingShifts, date, weekStart,
                weeklyTargets, contextYear, contextMonth, monthlyTargets, gaps,
                minimumScheduledMinutesPerDay,
                maximumScheduledMinutesPerDay,
                breakPolicy,
                operatingExceptions,
            )) continue;

            const candidates = active.flatMap((employee): ShiftCandidate[] => {
                if (!employee.availability.days.includes(dayOfWeek) ||
                    overlapsVacation(blockedPeriods, employee.id, date, date) ||
                    allShifts.some((shift) => shift.employeeId === employee.id && shift.date === date)) {
                    return [];
                }
                const employeeWeek = generatedForEmployeeInWeek(allShifts, employee.id, weekStart);
                const daysWorked = new Set(employeeWeek.map((shift) => shift.date)).size;
                if (daysWorked >= employee.maxDaysPerWeek) return [];
                const weeklyTarget = weeklyTargets.get(employee.id) ?? 0;
                const scheduled = getEmployeeContractualContributionMinutes(
                    employee.id, employeeWeek, breakPolicy,
                );
                const remaining = weeklyTarget - scheduled;
                const remainingDates = usableDatesRemaining(
                    employee, blockedPeriods, dates, date, daysWorked,
                );
                const candidate = bestShiftForEmployee(
                    employee, date, storeHours, gaps, remaining, remainingDates,
                    minimumScheduledMinutesPerDay,
                    getEffectiveMaximumScheduledMinutesPerDay(
                        employee, maximumScheduledMinutesPerDay,
                    ),
                    breakPolicy,
                    remainingEmployeeScheduledMinutesForDate(
                        employee, allShifts, date, maximumScheduledMinutesPerDay,
                    ),
                    operatingExceptions,
                );
                return candidate ? [{
                    ...candidate,
                    softRuleProtected: protectedDates.get(employee.id)?.has(date) ?? false,
                }] : [];
            }).sort((left, right) => compareCoverageCandidates(
                left, right, gaps, storeHours, operatingExceptions,
            ));

            const selected = candidates[0];
            if (!selected) break;
            generated.push({
                ...selected.shift,
                id: nextWeeklyShiftId(weekStart),
            });
        }
    }

    fulfillWeeklyTargets(
        active, blockedPeriods, storeHours, generated, existingShifts, dates, weekStart,
        weeklyTargets, contextYear, contextMonth, monthlyTargets, protectedDates,
        minimumScheduledMinutesPerDay,
        maximumScheduledMinutesPerDay,
        breakPolicy,
        () => nextWeeklyShiftId(weekStart),
        operatingExceptions,
    );
    return { shifts: generated };
}
