import { MAXIMUM_STANDARD_SHIFT_MINUTES } from "./shiftDurationPolicy";

import type {
    BreakPolicy,
    BreakPolicyRule,
    ContractualContributionMode,
    Shift,
} from "../types/planning";

export const SUPPORTED_BREAK_DURATIONS_MINUTES = [15, 30, 45, 60, 75, 90, 120] as const;

export const DEFAULT_BREAK_POLICY: BreakPolicy = {
    contractualContributionMode: "include-breaks",
    rules: [
        { minimumShiftMinutes: 300, breakMinutes: 15 },
        { minimumShiftMinutes: 360, breakMinutes: 30 },
        { minimumShiftMinutes: 420, breakMinutes: 45 },
        { minimumShiftMinutes: 480, breakMinutes: 60 },
    ],
};

export interface ShiftDurationMeasurements {
    readonly scheduledDurationMinutes: number;
    readonly allocatedBreakMinutes: number;
    readonly plannedWorkingMinutes: number;
    readonly contractualContributionMinutes: number;
}

export function isValidBreakPolicy(value: unknown): value is BreakPolicy {
    if (!isRecord(value) || !isContractualContributionMode(value.contractualContributionMode) ||
        !Array.isArray(value.rules)) return false;

    const thresholds = new Set<number>();
    return value.rules.every((candidate) => {
        if (!isRecord(candidate)) return false;
        const threshold = candidate.minimumShiftMinutes;
        const breakMinutes = candidate.breakMinutes;
        if (typeof threshold !== "number" || !Number.isInteger(threshold) || threshold < 1 ||
            threshold > MAXIMUM_STANDARD_SHIFT_MINUTES || thresholds.has(threshold)) return false;
        if (typeof breakMinutes !== "number" || !Number.isInteger(breakMinutes) ||
            !SUPPORTED_BREAK_DURATIONS_MINUTES.some((supported) => supported === breakMinutes) ||
            breakMinutes >= threshold) return false;
        thresholds.add(threshold);
        return true;
    });
}

export function cloneBreakPolicy(policy: BreakPolicy): BreakPolicy {
    return {
        contractualContributionMode: policy.contractualContributionMode,
        rules: policy.rules.map((rule) => ({ ...rule })),
    };
}

export function sortBreakPolicyRules(rules: readonly BreakPolicyRule[]): BreakPolicyRule[] {
    return rules.map((rule) => ({ ...rule }))
        .sort((left, right) => left.minimumShiftMinutes - right.minimumShiftMinutes);
}

export function calculateShiftDurations(
    scheduledDurationMinutes: number,
    policy: BreakPolicy,
): ShiftDurationMeasurements {
    if (!Number.isInteger(scheduledDurationMinutes) || scheduledDurationMinutes < 0 ||
        scheduledDurationMinutes > MAXIMUM_STANDARD_SHIFT_MINUTES) {
        throw new Error("Scheduled duration must be a whole number of minutes from 0 to 480.");
    }
    if (!isValidBreakPolicy(policy)) throw new Error("Break policy configuration is invalid.");

    const rule = policy.rules.reduce<BreakPolicyRule | null>((selected, candidate) =>
        candidate.minimumShiftMinutes <= scheduledDurationMinutes &&
            (!selected || candidate.minimumShiftMinutes > selected.minimumShiftMinutes)
            ? candidate
            : selected, null);
    const allocatedBreakMinutes = rule?.breakMinutes ?? 0;
    const plannedWorkingMinutes = scheduledDurationMinutes - allocatedBreakMinutes;
    return {
        scheduledDurationMinutes,
        allocatedBreakMinutes,
        plannedWorkingMinutes,
        contractualContributionMinutes: policy.contractualContributionMode === "include-breaks"
            ? scheduledDurationMinutes
            : plannedWorkingMinutes,
    };
}

export function getShiftBreakMinutes(shift: Shift, policy: BreakPolicy): number {
    const startMinutes = timeToMinutes(shift.start);
    const endMinutes = timeToMinutes(shift.end);
    const scheduledDurationMinutes = startMinutes === null || endMinutes === null
        ? -1
        : endMinutes - startMinutes;
    if (scheduledDurationMinutes < 0 || scheduledDurationMinutes > MAXIMUM_STANDARD_SHIFT_MINUTES ||
        !isValidBreakPolicy(policy)) return 0;
    return calculateShiftDurations(scheduledDurationMinutes, policy).allocatedBreakMinutes;
}

export function getShiftContractualContributionMinutes(
    shift: Shift,
    policy: BreakPolicy,
): number {
    const startMinutes = timeToMinutes(shift.start);
    const endMinutes = timeToMinutes(shift.end);
    const scheduledDurationMinutes = startMinutes === null || endMinutes === null
        ? -1
        : endMinutes - startMinutes;
    if (scheduledDurationMinutes < 0 || scheduledDurationMinutes > MAXIMUM_STANDARD_SHIFT_MINUTES ||
        !isValidBreakPolicy(policy)) return 0;
    return calculateShiftDurations(scheduledDurationMinutes, policy).contractualContributionMinutes;
}

export function getEmployeeContractualContributionMinutes(
    employeeId: string,
    shifts: readonly Shift[],
    policy: BreakPolicy,
): number {
    return shifts.filter((shift) => shift.employeeId === employeeId)
        .reduce((total, shift) => total + getShiftContractualContributionMinutes(shift, policy), 0);
}

/**
 * Finds the scheduled duration whose contribution gets closest to the requested
 * contribution without exceeding it. Enumeration is intentional: break
 * thresholds can make contribution discontinuous.
 */
export function findScheduledDurationForContractualContribution(
    requestedContributionMinutes: number,
    maximumScheduledMinutes: number,
    policy: BreakPolicy,
    minimumScheduledMinutes = 30,
    incrementMinutes = 30,
): number {
    let bestScheduled = 0;
    let bestContribution = 0;
    for (let scheduled = minimumScheduledMinutes;
        scheduled <= maximumScheduledMinutes;
        scheduled += incrementMinutes) {
        const contribution = calculateShiftDurations(scheduled, policy).contractualContributionMinutes;
        if (contribution > requestedContributionMinutes) continue;
        if (contribution > bestContribution ||
            (contribution === bestContribution && scheduled > bestScheduled)) {
            bestScheduled = scheduled;
            bestContribution = contribution;
        }
    }
    return bestScheduled;
}

export function getContractualContributionOptions(
    maximumScheduledMinutes: number,
    policy: BreakPolicy,
    minimumScheduledMinutes = 30,
    incrementMinutes = 30,
): number[] {
    const contributions = new Set<number>();
    for (let scheduled = minimumScheduledMinutes;
        scheduled <= maximumScheduledMinutes;
        scheduled += incrementMinutes) {
        const contribution = calculateShiftDurations(scheduled, policy).contractualContributionMinutes;
        if (contribution > 0) contributions.add(contribution);
    }
    return [...contributions].sort((left, right) => left - right);
}

function timeToMinutes(value: string): number | null {
    const match = /^(\d{2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59
        ? hours * 60 + minutes
        : null;
}

function isContractualContributionMode(value: unknown): value is ContractualContributionMode {
    return value === "include-breaks" || value === "exclude-breaks";
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
