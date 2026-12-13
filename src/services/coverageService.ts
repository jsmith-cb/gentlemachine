import {
    createDateKey,
    getShiftDurationMinutes,
    minutesToTime,
    timeToMinutes,
} from "./hoursService";
import { getOperatingHoursForDate } from "./storeHoursService";

import type {
    CoverageGap,
    PlannerState,
} from "../types/planning";

interface CoverageInterval {
    start: number;
    end: number;
}

export interface DailyCoverageAssessment {
    date: string;
    requiredStaffMinutes: number;
    fulfilledStaffMinutes: number;
    shortfallStaffMinutes: number;
    coveragePercent: number | null;
}

export interface CoverageAssessment {
    requiredStaffMinutes: number;
    fulfilledStaffMinutes: number;
    shortfallStaffMinutes: number;
    coveragePercent: number | null;
    fullyCoveredDays: number;
    attentionDays: number;
    daily: DailyCoverageAssessment[];
}

export interface StaffingProfileInterval {
    start: string;
    end: string;
    durationMinutes: number;
    employeeCount: number;
    requiredStaffingLevel: number;
    hasShortfall: boolean;
}

export interface DailyStaffingProfile {
    date: string;
    open: string;
    close: string;
    peakConcurrentEmployees: number;
    scheduledMinutes: number;
    intervals: StaffingProfileInterval[];
}

export interface StaffingProfile {
    peakConcurrentEmployees: number;
    daily: DailyStaffingProfile[];
}

/**
 * Builds an operating-hours staffing profile using 30-minute slices and exact
 * shift boundaries. Employees are counted once per slice even if their shifts overlap.
 */
export function getStaffingProfileForDates(
    state: PlannerState,
    dates: readonly string[],
): StaffingProfile {
    const daily = dates.flatMap((date): DailyStaffingProfile[] => {
        const operating = getOperatingHoursForDate(
            state.storeHours, date, state.operatingExceptions,
        );
        if (!operating) return [];
        const open = timeToMinutes(operating.open);
        const close = timeToMinutes(operating.close);
        const shifts = state.shifts.filter((shift) => shift.date === date);
        const boundaries = new Set<number>([open, close]);
        for (let boundary = open + 30; boundary < close; boundary += 30) boundaries.add(boundary);
        for (const shift of shifts) {
            const start = Math.max(open, timeToMinutes(shift.start));
            const end = Math.min(close, timeToMinutes(shift.end));
            if (start > open && start < close) boundaries.add(start);
            if (end > open && end < close) boundaries.add(end);
        }
        const ordered = [...boundaries].sort((left, right) => left - right);
        const gaps = getCoverageGapsForDate(state, date).map((gap) => ({
            start: timeToMinutes(gap.start), end: timeToMinutes(gap.end),
        }));
        const intervals = ordered.slice(0, -1).map((start, index): StaffingProfileInterval => {
            const end = ordered[index + 1]!;
            const employeeCount = new Set(shifts
                .filter((shift) => timeToMinutes(shift.start) < end && timeToMinutes(shift.end) > start)
                .map(({ employeeId }) => employeeId)).size;
            return {
                start: minutesToTime(start),
                end: minutesToTime(end),
                durationMinutes: end - start,
                employeeCount,
                requiredStaffingLevel: 1,
                hasShortfall: gaps.some((gap) => gap.start < end && gap.end > start),
            };
        });
        return [{
            date,
            open: operating.open,
            close: operating.close,
            peakConcurrentEmployees: Math.max(0, ...intervals.map(({ employeeCount }) => employeeCount)),
            scheduledMinutes: shifts.reduce(
                (total, shift) => total + getShiftDurationMinutes(shift), 0,
            ),
            intervals,
        }];
    });
    return {
        peakConcurrentEmployees: Math.max(
            0, ...daily.map(({ peakConcurrentEmployees }) => peakConcurrentEmployees),
        ),
        daily,
    };
}

/**
 * Assesses the authoritative one-person opening-hours requirement.
 * Fulfillment is capped per interval, so excess staffing cannot conceal a gap.
 */
export function getCoverageAssessmentForDates(
    state: PlannerState,
    dates: readonly string[],
): CoverageAssessment {
    const daily = dates.flatMap((date): DailyCoverageAssessment[] => {
        const operating = getOperatingHoursForDate(
            state.storeHours, date, state.operatingExceptions,
        );
        if (!operating) return [];
        const requiredStaffMinutes = timeToMinutes(operating.close) - timeToMinutes(operating.open);
        const shortfallStaffMinutes = getCoverageGapsForDate(state, date)
            .reduce((total, gap) => total + timeToMinutes(gap.end) - timeToMinutes(gap.start), 0);
        const fulfilledStaffMinutes = Math.max(0, requiredStaffMinutes - shortfallStaffMinutes);
        return [{
            date,
            requiredStaffMinutes,
            fulfilledStaffMinutes,
            shortfallStaffMinutes,
            coveragePercent: requiredStaffMinutes === 0
                ? null
                : Math.floor((fulfilledStaffMinutes / requiredStaffMinutes) * 100),
        }];
    });
    const requiredStaffMinutes = daily.reduce((total, value) => total + value.requiredStaffMinutes, 0);
    const fulfilledStaffMinutes = daily.reduce((total, value) => total + value.fulfilledStaffMinutes, 0);
    const shortfallStaffMinutes = daily.reduce((total, value) => total + value.shortfallStaffMinutes, 0);
    return {
        requiredStaffMinutes,
        fulfilledStaffMinutes,
        shortfallStaffMinutes,
        coveragePercent: requiredStaffMinutes === 0
            ? null
            : Math.floor((fulfilledStaffMinutes / requiredStaffMinutes) * 100),
        fullyCoveredDays: daily.filter(({ shortfallStaffMinutes: shortfall }) => shortfall === 0).length,
        attentionDays: daily.filter(({ shortfallStaffMinutes: shortfall }) => shortfall > 0).length,
        daily,
    };
}

export function getCoverageGapsForMonth(
    state: PlannerState,
): CoverageGap[] {
    const gaps:
        CoverageGap[] = [];

    const daysInMonth =
        new Date(
            Date.UTC(
                state.selectedYear,
                state.selectedMonth,
                0,
            ),
        ).getUTCDate();

    for (
        let day = 1;
        day <= daysInMonth;
        day += 1
    ) {
        const date =
            createDateKey(
                state.selectedYear,
                state.selectedMonth,
                day,
            );

        if (!getOperatingHoursForDate(state.storeHours, date, state.operatingExceptions)) continue;

        gaps.push(
            ...getCoverageGapsForDate(
                state,
                date,
            ),
        );
    }

    return gaps;
}

export function getCoverageGapsForDate(
    state: PlannerState,
    date: string,
): CoverageGap[] {
    const operating = getOperatingHoursForDate(
        state.storeHours, date, state.operatingExceptions,
    );
    if (!operating) return [];
    const storeOpen = timeToMinutes(operating.open);
    const storeClose = timeToMinutes(operating.close);

    const intervals:
        CoverageInterval[] =
        state.shifts
            .filter(
                (shift) =>
                    shift.date ===
                    date,
            )
            .map(
                (shift) => ({
                    start:
                        Math.max(
                            timeToMinutes(
                                shift.start,
                            ),
                            storeOpen,
                        ),

                    end:
                        Math.min(
                            timeToMinutes(
                                shift.end,
                            ),
                            storeClose,
                        ),
                }),
            )
            .filter(
                ({ start, end }) =>
                    end > start,
            )
            .sort(
                (left, right) =>
                    left.start -
                    right.start,
            );

    if (
        intervals.length === 0
    ) {
        return [
            {
                date,
                start:
                    operating.open,
                end:
                    operating.close,
            },
        ];
    }

    const gaps:
        CoverageGap[] = [];

    let coveredUntil =
        storeOpen;

    for (
        const interval
        of intervals
    ) {
        if (
            interval.start >
            coveredUntil
        ) {
            gaps.push({
                date,
                start:
                    minutesToTime(
                        coveredUntil,
                    ),
                end:
                    minutesToTime(
                        interval.start,
                    ),
            });
        }

        coveredUntil =
            Math.max(
                coveredUntil,
                interval.end,
            );
    }

    if (
        coveredUntil <
        storeClose
    ) {
        gaps.push({
            date,
            start:
                minutesToTime(
                    coveredUntil,
                ),
            end:
                operating.close,
        });
    }

    return gaps;
}
