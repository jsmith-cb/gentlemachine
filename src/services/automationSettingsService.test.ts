import { describe, expect, it } from "vitest";
import {
    DEFAULT_MINIMUM_AUTOMATED_SHIFT_MINUTES,
    isValidMinimumAutomatedShiftMinutes,
} from "./automationSettingsService";

describe("minimum automated shift duration", () => {
    it("defaults to two hours", () => {
        expect(DEFAULT_MINIMUM_AUTOMATED_SHIFT_MINUTES).toBe(120);
    });

    it.each([30, 120, 240, 480])("accepts %i minutes", (minutes) => {
        expect(isValidMinimumAutomatedShiftMinutes(minutes)).toBe(true);
    });

    it.each([0, 29, 45, 481, 510, 120.5, "120", null])("rejects %s", (value) => {
        expect(isValidMinimumAutomatedShiftMinutes(value)).toBe(false);
    });
});
