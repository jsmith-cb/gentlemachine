import { describe, expect, it } from "vitest";
import {
    calculateShiftDurations,
    DEFAULT_BREAK_POLICY,
    findScheduledDurationForContractualContribution,
    getShiftBreakMinutes,
    isValidBreakPolicy,
} from "./breakPolicyService";

describe("break policy", () => {
    it("provides the approved default policy", () => {
        expect(DEFAULT_BREAK_POLICY).toEqual({
            contractualContributionMode: "include-breaks",
            rules: [
                { minimumShiftMinutes: 300, breakMinutes: 15 },
                { minimumShiftMinutes: 360, breakMinutes: 30 },
                { minimumShiftMinutes: 420, breakMinutes: 45 },
                { minimumShiftMinutes: 480, breakMinutes: 60 },
            ],
        });
    });

    it.each([
        [299, 0],
        [300, 15],
        [359, 15],
        [360, 30],
        [419, 30],
        [420, 45],
        [479, 45],
        [480, 60],
    ])("applies the greatest qualifying threshold at %i minutes", (duration, expectedBreak) => {
        expect(calculateShiftDurations(duration, DEFAULT_BREAK_POLICY)).toMatchObject({
            scheduledDurationMinutes: duration,
            allocatedBreakMinutes: expectedBreak,
            plannedWorkingMinutes: duration - expectedBreak,
            contractualContributionMinutes: duration,
        });
    });

    it("is independent of rule ordering and does not accumulate rules", () => {
        const policy = {
            contractualContributionMode: "include-breaks" as const,
            rules: [...DEFAULT_BREAK_POLICY.rules].reverse(),
        };
        expect(calculateShiftDurations(480, policy).allocatedBreakMinutes).toBe(60);
    });

    it("supports both contractual contribution modes", () => {
        expect(calculateShiftDurations(480, {
            ...DEFAULT_BREAK_POLICY,
            contractualContributionMode: "exclude-breaks",
        }).contractualContributionMinutes).toBe(420);
        expect(calculateShiftDurations(480, DEFAULT_BREAK_POLICY)
            .contractualContributionMinutes).toBe(480);
    });

    it("derives a shift break from the authoritative scheduled duration calculation", () => {
        expect(getShiftBreakMinutes({
            id: "shift", employeeId: "employee", date: "2026-12-01", start: "10:00", end: "18:00",
        }, DEFAULT_BREAK_POLICY)).toBe(60);
    });

    it("accepts an empty rule collection as zero inferred break allocation", () => {
        const policy = { contractualContributionMode: "exclude-breaks" as const, rules: [] };
        expect(isValidBreakPolicy(policy)).toBe(true);
        expect(calculateShiftDurations(480, policy)).toEqual({
            scheduledDurationMinutes: 480,
            allocatedBreakMinutes: 0,
            plannedWorkingMinutes: 480,
            contractualContributionMinutes: 480,
        });
    });

    it.each([15, 30, 45, 60, 75, 90, 120])(
        "accepts the supported %i-minute break duration",
        (breakMinutes) => {
            expect(isValidBreakPolicy({
                contractualContributionMode: "include-breaks",
                rules: [{ minimumShiftMinutes: 480, breakMinutes }],
            })).toBe(true);
        },
    );

    it.each([0, 5, 17, 105, 121])(
        "rejects the unsupported %i-minute break duration",
        (breakMinutes) => {
            expect(isValidBreakPolicy({
                contractualContributionMode: "include-breaks",
                rules: [{ minimumShiftMinutes: 480, breakMinutes }],
            })).toBe(false);
        },
    );

    it.each([
        null,
        {},
        { contractualContributionMode: "paid", rules: [] },
        { contractualContributionMode: "include-breaks", rules: [{ minimumShiftMinutes: 0, breakMinutes: 0 }] },
        { contractualContributionMode: "include-breaks", rules: [{ minimumShiftMinutes: 481, breakMinutes: 0 }] },
        { contractualContributionMode: "include-breaks", rules: [{ minimumShiftMinutes: 60.5, breakMinutes: 5 }] },
        { contractualContributionMode: "include-breaks", rules: [{ minimumShiftMinutes: 60, breakMinutes: -1 }] },
        { contractualContributionMode: "include-breaks", rules: [{ minimumShiftMinutes: 60, breakMinutes: 60 }] },
        { contractualContributionMode: "include-breaks", rules: [
            { minimumShiftMinutes: 60, breakMinutes: 5 },
            { minimumShiftMinutes: 60, breakMinutes: 10 },
        ] },
    ])("rejects malformed configuration %#", (policy) => {
        expect(isValidBreakPolicy(policy)).toBe(false);
    });

    it("rejects invalid calculation inputs instead of inventing a fallback", () => {
        expect(() => calculateShiftDurations(481, DEFAULT_BREAK_POLICY)).toThrow(
            "Scheduled duration must be a whole number of minutes from 0 to 480.",
        );
        expect(() => calculateShiftDurations(60, {
            contractualContributionMode: "exclude-breaks",
            rules: [{ minimumShiftMinutes: 60, breakMinutes: 60 }],
        })).toThrow("Break policy configuration is invalid.");
    });

    it("searches discontinuous break thresholds without assuming monotonic contribution", () => {
        const policy = {
            contractualContributionMode: "exclude-breaks" as const,
            rules: [{ minimumShiftMinutes: 300, breakMinutes: 120 }],
        };

        expect(calculateShiftDurations(270, policy).contractualContributionMinutes).toBe(270);
        expect(calculateShiftDurations(300, policy).contractualContributionMinutes).toBe(180);
        expect(findScheduledDurationForContractualContribution(270, 300, policy)).toBe(270);
    });
});
