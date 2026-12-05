import { describe, expect, it } from "vitest";
import { parseBreakPolicyInput, parsePreviewDuration } from "./SettingsPage";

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

    it("distinguishes an empty preview from an explicit zero-minute duration", () => {
        expect(parsePreviewDuration(undefined)).toBeNull();
        expect(parsePreviewDuration("")).toBeNull();
        expect(parsePreviewDuration("   ")).toBeNull();
        expect(parsePreviewDuration("0")).toBe(0);
        expect(parsePreviewDuration("300.5")).toBeNull();
    });
});
