import { describe, expect, it } from "vitest";
import {
    applyDayPlanningChanges,
    availableTeamForDay,
    getDayPlanningTransitionError,
} from "./dayPlanningService";
import { createInitialPlannerState } from "../state/plannerState";
import { cloneStoreHours, DEFAULT_STORE_HOURS } from "./storeHoursService";
import { validateShift } from "./validationService";

describe("day planning availability", () => {
    it("uses legal default hours and excludes vacation and inactive team members", () => {
        const state = createInitialPlannerState([], undefined, []);
        const employee = state.employees[0]!;
        state.employees = [
            { ...employee, id: "available", availability: { days: [1], dayHours: { 1: { earliestStart: "12:00", latestEnd: "18:00" } } } },
            { ...employee, id: "vacation", availability: { days: [1] } },
            { ...employee, id: "inactive", status: "inactive", availability: { days: [1] } },
        ];
        state.vacations = [{ id: "v", employeeId: "vacation", startDate: "2026-09-21", endDate: "2026-09-21" }];
        expect(availableTeamForDay(state, "2026-09-21").map(({ employee, start, end }) =>
            [employee.id, start, end])).toEqual([["available", "10:30", "20:30"]]);
    });

    it("uses changed operating hours and excludes a closed weekday", () => {
        const storeHours = cloneStoreHours(DEFAULT_STORE_HOURS);
        storeHours.days = storeHours.days.map((day) => day.dayOfWeek === 1
            ? { dayOfWeek: 1, isOpen: true, openTime: "09:00", closeTime: "18:00" }
            : day.dayOfWeek === 3
                ? { dayOfWeek: 3, isOpen: false }
                : day);
        const state = createInitialPlannerState([], undefined, [], storeHours);

        expect(availableTeamForDay(state, "2026-09-21")[0]).toMatchObject({
            start: "09:00",
            end: "18:00",
        });
        expect(availableTeamForDay(state, "2026-09-23")).toEqual([]);
    });
});

describe("saving a day plan", () => {
    it("compares repeated overtime corrections with the latest accepted working draft", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 11;
        state.employees = [{
            ...state.employees[0]!,
            id: "a",
            weeklyTargetMinutes: 35 * 60,
            allowOvertime: false,
        }];
        state.shifts = [2, 3, 4, 5, 6].map((day) => ({
            id: `shift-${day}`,
            employeeId: "a",
            date: `2026-11-0${day}`,
            start: "10:30",
            end: "18:30",
        }));
        const original = state.shifts[0]!;
        let accepted = [{ ...original, end: "16:30" }];

        expect(getDayPlanningTransitionError(state, [], [], accepted[0]!)).toBeNull();
        expect(getDayPlanningTransitionError(
            state, accepted, [], { ...original, end: "17:30" },
        )).toContain("Overtime is disabled");
        expect(accepted[0]!.end).toBe("16:30");

        const furtherReduction = { ...original, end: "15:30" };
        expect(getDayPlanningTransitionError(state, accepted, [], furtherReduction)).toBeNull();
        accepted = [furtherReduction];

        const resolved = { ...original, end: "13:30" };
        expect(getDayPlanningTransitionError(state, accepted, [], resolved)).toBeNull();
    });

    it("includes other accepted Day Planning drafts in the overtime transition baseline", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 11;
        state.employees = [{
            ...state.employees[0]!, id: "a", weeklyTargetMinutes: 35 * 60, allowOvertime: false,
        }];
        state.shifts = [2, 3, 4, 5, 6].map((day) => ({
            id: `shift-${day}`, employeeId: "a", date: `2026-11-0${day}`,
            start: "10:30", end: "18:00",
        }));
        const acceptedOtherShift = { ...state.shifts[0]!, end: "16:30" };
        const candidate = { ...state.shifts[1]!, end: "18:30" };

        expect(getDayPlanningTransitionError(
            state, [acceptedOtherShift], [], candidate,
        )).toContain("Overtime is disabled");
    });

    it("exposes the shared daily scheduled-hours error for a staged multi-shift plan", () => {
        const state = createInitialPlannerState();
        state.employees = [{
            ...state.employees[0]!, maximumScheduledMinutesPerDay: 6 * 60,
        }];
        const first = {
            id: "first", employeeId: "a", date: "2026-09-21",
            start: "10:30", end: "14:30",
        };
        const second = {
            id: "second", employeeId: "a", date: "2026-09-21",
            start: "15:00", end: "18:00",
        };
        const projected = applyDayPlanningChanges([], [first, second], []);

        expect(validateShift({ ...state, shifts: projected }, second, false, "2026-01-01")).toContainEqual(
            expect.objectContaining({
                severity: "error", category: "hours",
                message: expect.stringContaining("Maximum is 6:00"),
            }),
        );
    });

    it("commits multiple drafts and edits together while retaining other days", () => {
        const original = { id: "one", employeeId: "a", date: "2026-09-21", start: "10:30", end: "12:30" };
        const otherDay = { ...original, id: "other-day", date: "2026-09-22" };
        const updated = { ...original, end: "13:00" };
        const added = { ...original, id: "two", employeeId: "b", start: "12:00", end: "18:00" };
        expect(applyDayPlanningChanges([original, otherDay], [updated, added], []))
            .toEqual([updated, otherDay, added]);
        expect(original.end).toBe("12:30");
    });

    it("does not move a same-id shift from another week onto the edited day", () => {
        const previousWeek = {
            id: "colliding-id", employeeId: "a", date: "2026-11-05", start: "10:30", end: "15:30",
        };
        const currentWeek = {
            id: "colliding-id", employeeId: "a", date: "2026-11-12", start: "12:00", end: "17:00",
        };
        const editedCurrentWeek = { ...currentWeek, end: "18:30" };

        expect(applyDayPlanningChanges(
            [previousWeek, currentWeek], [editedCurrentWeek], [],
        )).toEqual([previousWeek, editedCurrentWeek]);

        const state = createInitialPlannerState([previousWeek, currentWeek]);
        state.employees = [{
            ...state.employees[0]!, id: "a", maximumScheduledMinutesPerDay: 7 * 60 + 30,
        }];
        const projected = applyDayPlanningChanges(state.shifts, [editedCurrentWeek], []);
        expect(validateShift({ ...state, shifts: projected }, editedCurrentWeek)
            .some(({ category }) => category === "hours")).toBe(false);
    });

    it("applies staged removals in the same batch", () => {
        const removed = { id: "one", employeeId: "a", date: "2026-09-21", start: "10:30", end: "12:30" };
        const added = { ...removed, id: "two" };
        expect(applyDayPlanningChanges([removed], [added], ["one"])).toEqual([added]);
    });
});
