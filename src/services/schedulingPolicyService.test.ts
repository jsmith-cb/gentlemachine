import { describe, expect, it } from "vitest";
import {
    DEFAULT_MINIMUM_SCHEDULED_MINUTES_PER_DAY,
    DEFAULT_MAXIMUM_SCHEDULED_MINUTES_PER_DAY,
    isValidSchedulingBoundary,
    isValidBusinessSchedulingPolicy,
    isValidEmployeeMaximumScheduledMinutesPerDay,
} from "./schedulingPolicyService";

describe("business daily scheduling policy", () => {
    it("defaults to two hours", () => {
        expect(DEFAULT_MINIMUM_SCHEDULED_MINUTES_PER_DAY).toBe(120);
    });

    it("defaults the maximum to eight hours", () => {
        expect(DEFAULT_MAXIMUM_SCHEDULED_MINUTES_PER_DAY).toBe(480);
    });

    it.each([30, 120, 240, 480])("accepts %i minutes", (minutes) => {
        expect(isValidSchedulingBoundary(minutes)).toBe(true);
    });

    it.each([0, 29, 45, 481, 510, 120.5, "120", null])("rejects %s", (value) => {
        expect(isValidSchedulingBoundary(value)).toBe(false);
    });

    it.each([
        [120, 480, true],
        [240, 240, true],
        [240, 480, true],
        [480, 240, false],
        [45, 480, false],
        [120, null, false],
    ])("validates minimum %s and maximum %s as %s", (minimum, maximum, expected) => {
        expect(isValidBusinessSchedulingPolicy(minimum, maximum)).toBe(expected);
    });

    it("only accepts an explicit Employee maximum within the business boundaries", () => {
        expect(isValidEmployeeMaximumScheduledMinutesPerDay(120, 120, 480)).toBe(true);
        expect(isValidEmployeeMaximumScheduledMinutesPerDay(300, 120, 480)).toBe(true);
        expect(isValidEmployeeMaximumScheduledMinutesPerDay(480, 120, 480)).toBe(true);
        expect(isValidEmployeeMaximumScheduledMinutesPerDay(90, 120, 480)).toBe(false);
        expect(isValidEmployeeMaximumScheduledMinutesPerDay(510, 120, 480)).toBe(false);
    });
});
