import { describe, expect, it } from "vitest";
import { employeeToRow, settingsToRow } from "./crewRowWriters";
import type { Employee } from "../types/planning";
import { DEFAULT_BREAK_POLICY } from "../services/breakPolicyService";
import { DEFAULT_SOFT_RULE_SETTINGS } from "../services/softRulesService";
import { DEFAULT_STORE_HOURS } from "../services/storeHoursService";

const BUSINESS_ID = "20000000-0000-4000-8000-000000000001";

function employee(allowOvertime: boolean): Employee {
    return {
        id: "30000000-0000-4000-8000-000000000001",
        employeeNumber: "A-1",
        status: "active",
        firstName: "Alex",
        lastName: "Example",
        weeklyTargetMinutes: 35 * 60,
        allowOvertime,
        maxDaysPerWeek: 5,
        availability: { days: [1, 2, 3, 4, 5] },
    };
}

describe("canonical employee row writing", () => {
    it.each([true, false])("persists allowOvertime=%s explicitly", (allowOvertime) => {
        expect(employeeToRow(BUSINESS_ID, employee(allowOvertime)))
            .toMatchObject({ allow_overtime: allowOvertime });
    });
});

describe("canonical business settings row writing", () => {
    it("persists the break policy without dropping unrelated settings", () => {
        expect(settingsToRow(BUSINESS_ID, {
            storeHours: DEFAULT_STORE_HOURS,
            softRules: DEFAULT_SOFT_RULE_SETTINGS,
            minimumScheduledMinutesPerDay: 120,
            maximumScheduledMinutesPerDay: 480,
            breakPolicy: DEFAULT_BREAK_POLICY,
        })).toEqual({
            business_id: BUSINESS_ID,
            store_hours: DEFAULT_STORE_HOURS,
            soft_rules: DEFAULT_SOFT_RULE_SETTINGS,
            minimum_scheduled_minutes_per_day: 120,
            maximum_scheduled_minutes_per_day: 480,
            break_policy: DEFAULT_BREAK_POLICY,
        });
    });

    it("rejects malformed break policy writes", () => {
        expect(() => settingsToRow(BUSINESS_ID, {
            storeHours: DEFAULT_STORE_HOURS,
            softRules: DEFAULT_SOFT_RULE_SETTINGS,
            minimumScheduledMinutesPerDay: 120,
            maximumScheduledMinutesPerDay: 480,
            breakPolicy: {
                contractualContributionMode: "include-breaks",
                rules: [{ minimumShiftMinutes: 60, breakMinutes: 60 }],
            },
        })).toThrow("Cannot persist an invalid business settings.");
    });

    it("rejects an automation minimum above its maximum", () => {
        expect(() => settingsToRow(BUSINESS_ID, {
            storeHours: DEFAULT_STORE_HOURS,
            softRules: DEFAULT_SOFT_RULE_SETTINGS,
            minimumScheduledMinutesPerDay: 480,
            maximumScheduledMinutesPerDay: 240,
            breakPolicy: DEFAULT_BREAK_POLICY,
        })).toThrow("Cannot persist an invalid business settings.");
    });
});
