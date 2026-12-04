import { describe, expect, it } from "vitest";
import { employeeToRow } from "./crewRowWriters";
import type { Employee } from "../types/planning";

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
