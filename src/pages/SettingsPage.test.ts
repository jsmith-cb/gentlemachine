import { describe, expect, it } from "vitest";
import {
    breakPolicySettingsSignature,
    firstUnusedStandardThreshold,
    formatSettingsDuration,
    parseBreakPolicyInput,
    parsePreviewDuration,
    standardBreakDurationOptions,
    standardShiftDurationOptions,
} from "./SettingsPage";

describe("Break Policy settings input", () => {
    it("distinguishes empty rule inputs from explicit zero", () => {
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
        }])).toEqual({
            contractualContributionMode: "include-breaks",
            rules: [{ minimumShiftMinutes: 300, breakMinutes: 0 }],
        });
    });

    it("rejects missing and fractional inputs before constructing policy data", () => {
        expect(parseBreakPolicyInput(undefined, [])).toBeNull();
        expect(parseBreakPolicyInput("exclude-breaks", [{
            minimumShiftMinutes: "300.5",
            breakMinutes: "15",
        }])).toBeNull();
    });

    it("preserves valid integer-minute values outside the standard UI increments", () => {
        expect(parseBreakPolicyInput("exclude-breaks", [{
            minimumShiftMinutes: "301",
            breakMinutes: "17",
        }])).toEqual({
            contractualContributionMode: "exclude-breaks",
            rules: [{ minimumShiftMinutes: 301, breakMinutes: 17 }],
        });
    });

    it("distinguishes an empty preview from an explicit zero-minute duration", () => {
        expect(parsePreviewDuration(undefined)).toBeNull();
        expect(parsePreviewDuration("")).toBeNull();
        expect(parsePreviewDuration("   ")).toBeNull();
        expect(parsePreviewDuration("0")).toBe(0);
        expect(parsePreviewDuration("300.5")).toBeNull();
    });

    it("excludes transient preview duration from break-policy dirty state", () => {
        const configuration = {
            contractualContributionMode: "include-breaks",
            rules: [{ minimumShiftMinutes: "300", breakMinutes: "15" }],
        };
        const baseline = breakPolicySettingsSignature({ ...configuration, previewDuration: "480" });

        expect(breakPolicySettingsSignature({ ...configuration, previewDuration: "0" })).toBe(baseline);
        expect(breakPolicySettingsSignature({
            ...configuration,
            rules: [{ minimumShiftMinutes: "300", breakMinutes: "30" }],
            previewDuration: "480",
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

    it("provides five-minute break selections below the threshold", () => {
        const options = standardBreakDurationOptions(60);
        expect(options).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
        expect(options).not.toContain(60);
    });

    it("preserves off-increment and newly invalid selected break values without changing them", () => {
        expect(standardBreakDurationOptions(60, 17)).toContain(17);
        expect(standardBreakDurationOptions(30, 45)).toContain(45);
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
