import { describe, expect, it } from "vitest";
import {
    breakPolicySettingsSignature,
    firstUnusedStandardThreshold,
    formatSettingsDuration,
    getBreakPolicyPreviewRows,
    parseBreakPolicyInput,
    standardBreakDurationOptions,
    standardShiftDurationOptions,
} from "./SettingsPage";

describe("Break Policy settings input", () => {
    it("rejects empty and unsupported zero-minute rule inputs", () => {
        expect(parseBreakPolicyInput("include-breaks", [{
            minimumShiftMinutes: "300",
            breakMinutes: "",
        }])).toBeNull();
        expect(parseBreakPolicyInput("include-breaks", [{
            minimumShiftMinutes: "",
            breakMinutes: "0",
        }])).toBeNull();
        expect(parseBreakPolicyInput("include-breaks", [{
            minimumShiftMinutes: "300",
            breakMinutes: "0",
        }])).toBeNull();
    });

    it("rejects missing and fractional inputs before constructing policy data", () => {
        expect(parseBreakPolicyInput(undefined, [])).toBeNull();
        expect(parseBreakPolicyInput("exclude-breaks", [{
            minimumShiftMinutes: "300.5",
            breakMinutes: "15",
        }])).toBeNull();
    });

    it("rejects unsupported break durations while preserving valid threshold precision", () => {
        expect(parseBreakPolicyInput("exclude-breaks", [{
            minimumShiftMinutes: "301",
            breakMinutes: "17",
        }])).toBeNull();
        expect(parseBreakPolicyInput("exclude-breaks", [{
            minimumShiftMinutes: "301",
            breakMinutes: "15",
        }])).toEqual({
            contractualContributionMode: "exclude-breaks",
            rules: [{ minimumShiftMinutes: 301, breakMinutes: 15 }],
        });
    });

    it("derives sorted preview rows from the current policy", () => {
        const rows = getBreakPolicyPreviewRows({
            contractualContributionMode: "include-breaks",
            rules: [
                { minimumShiftMinutes: 420, breakMinutes: 45 },
                { minimumShiftMinutes: 300, breakMinutes: 15 },
                { minimumShiftMinutes: 360, breakMinutes: 30 },
            ],
        });

        expect(rows).toEqual([
            { scheduledDurationMinutes: 300, allocatedBreakMinutes: 15, plannedWorkingMinutes: 285,
                contractualContributionMinutes: 300 },
            { scheduledDurationMinutes: 360, allocatedBreakMinutes: 30, plannedWorkingMinutes: 330,
                contractualContributionMinutes: 360 },
            { scheduledDurationMinutes: 420, allocatedBreakMinutes: 45, plannedWorkingMinutes: 375,
                contractualContributionMinutes: 420 },
        ]);
    });

    it("recalculates contractual preview values for exclude-breaks mode", () => {
        expect(getBreakPolicyPreviewRows({
            contractualContributionMode: "exclude-breaks",
            rules: [{ minimumShiftMinutes: 301, breakMinutes: 15 }],
        })).toEqual([{
            scheduledDurationMinutes: 301,
            allocatedBreakMinutes: 15,
            plannedWorkingMinutes: 286,
            contractualContributionMinutes: 286,
        }]);
    });

    it("supports an empty rule collection", () => {
        expect(getBreakPolicyPreviewRows({ contractualContributionMode: "include-breaks", rules: [] })).toEqual([]);
    });

    it("derives break-policy dirty state only from persisted configuration", () => {
        const configuration = {
            contractualContributionMode: "include-breaks",
            rules: [{ minimumShiftMinutes: "300", breakMinutes: "15" }],
        };
        const baseline = breakPolicySettingsSignature(configuration);

        expect(breakPolicySettingsSignature(configuration)).toBe(baseline);
        expect(breakPolicySettingsSignature({
            ...configuration,
            rules: [{ minimumShiftMinutes: "300", breakMinutes: "30" }],
        })).not.toBe(baseline);
    });

    it("provides human-readable standard shift selections in 30-minute increments", () => {
        const options = standardShiftDurationOptions();
        expect(options[0]).toBe(30);
        expect(options.at(-1)).toBe(480);
        expect(options.every((value, index) => index === 0 || value - options[index - 1] === 30)).toBe(true);
        expect(options.map(formatSettingsDuration)).toContain("5 hours 30 min");
    });

    it("includes zero only for preview selections and preserves valid off-increment values", () => {
        expect(standardShiftDurationOptions(37)).toContain(37);
        expect(standardShiftDurationOptions(37)).not.toContain(0);
        expect(standardShiftDurationOptions(37, true)).toEqual(expect.arrayContaining([0, 37, 480]));
    });

    it("provides only the approved break durations below the threshold", () => {
        expect(standardBreakDurationOptions(480)).toEqual([15, 30, 45, 60, 75, 90, 120]);
        expect(standardBreakDurationOptions(60)).toEqual([15, 30, 45]);
        expect(standardBreakDurationOptions(30)).toEqual([15]);
    });

    it("does not expose zero, off-list, or threshold-equal break durations", () => {
        expect(standardBreakDurationOptions(480)).not.toEqual(expect.arrayContaining([0, 17, 480]));
    });

    it("selects the first unused standard threshold and reports exhaustion", () => {
        expect(firstUnusedStandardThreshold(new Set([30, 60]))).toBe(90);
        expect(firstUnusedStandardThreshold(new Set(standardShiftDurationOptions()))).toBeNull();
    });

    it.each([
        [0, "0 minutes"],
        [5, "5 minutes"],
        [15, "15 minutes"],
        [60, "1 hour"],
        [90, "1 hour 30 min"],
        [300, "5 hours"],
        [330, "5 hours 30 min"],
        [480, "8 hours"],
    ])("formats %i minutes for merchant-facing duration controls", (minutes, expected) => {
        expect(formatSettingsDuration(minutes)).toBe(expected);
    });
});
