import { MAXIMUM_STANDARD_SHIFT_MINUTES } from "./shiftDurationPolicy";

import type {
    BreakPolicy,
    BreakPolicyRule,
    ContractualContributionMode,
} from "../types/planning";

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
            breakMinutes < 0 || breakMinutes >= threshold) return false;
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

function isContractualContributionMode(value: unknown): value is ContractualContributionMode {
    return value === "include-breaks" || value === "exclude-breaks";
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
