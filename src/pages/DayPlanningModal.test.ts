import { describe, expect, it } from "vitest";
import { moveShiftWithinDay } from "../services/dayPlanningService";

const shift = {
    id: "shift-a",
    employeeId: "employee-a",
    date: "2026-11-12",
    start: "12:00",
    end: "18:30",
};

describe("Day Planning shift movement", () => {
    it("moves the complete shift while preserving its duration", () => {
        expect(moveShiftWithinDay(shift, 60, 10 * 60 + 30, 20 * 60 + 30)).toMatchObject({
            start: "13:00",
            end: "19:30",
        });
    });

    it("clamps movement at store opening and closing", () => {
        expect(moveShiftWithinDay(shift, -180, 10 * 60 + 30, 20 * 60 + 30)).toMatchObject({
            start: "10:30",
            end: "17:00",
        });
        expect(moveShiftWithinDay(shift, 180, 10 * 60 + 30, 20 * 60 + 30)).toMatchObject({
            start: "14:00",
            end: "20:30",
        });
    });
});
