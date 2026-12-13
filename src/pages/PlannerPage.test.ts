import { describe, expect, it } from "vitest";
import { createInitialPlannerState } from "../state/plannerState";
import {
    createWeekDiscardTransaction,
    createWeekSaveTransaction,
    createShiftDeleteTransaction,
    generateDraftForEmptyPlanningWeek,
    getWeekPersistenceBlockingIssues,
    planningWeekHasShifts,
    weekHasWorkingChanges,
} from "./PlannerPage";
import { renderWeeklyWorkspace } from "./WeeklyWorkspace";
import { isSchedulePersistenceBlockingIssue, validatePlannerState } from "../services/validationService";

describe("Planner weekly generation integration", () => {
    function overtimeState() {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 11;
        state.employees = [{
            ...state.employees[0]!, id: "a", weeklyTargetMinutes: 35 * 60, allowOvertime: false,
        }];
        state.shifts = [2, 3, 4, 5, 6].map((day) => ({
            id: `shift-${day}`, employeeId: "a", date: `2026-11-0${day}`,
            start: "10:30", end: "18:30",
        }));
        return state;
    }

    it("blocks persistence of a partially corrected overtime week but permits the resolved week", () => {
        const state = overtimeState();
        const partial = state.shifts.map((shift, index) =>
            index === 0 ? { ...shift, end: "16:30" } : shift);
        const resolved = state.shifts.map((shift, index) =>
            index === 0 ? { ...shift, end: "13:30" } : shift);

        expect(getWeekPersistenceBlockingIssues(state, partial, "2026-11-02"))
            .toContainEqual(expect.objectContaining({
                severity: "error", category: "hours", employeeId: "a",
            }));
        expect(getWeekPersistenceBlockingIssues(state, resolved, "2026-11-02"))
            .not.toContainEqual(expect.objectContaining({
                message: expect.stringContaining("Overtime is disabled"),
            }));
    });

    it("blocks a partial corrective deletion and permits deletion that fully resolves overtime", () => {
        const state = overtimeState();
        const twoHourShift = {
            id: "two-hour", employeeId: "a", date: "2026-11-07", start: "10:30", end: "12:30",
        };
        const fiveHourShift = {
            id: "five-hour", employeeId: "a", date: "2026-11-07", start: "12:30", end: "17:30",
        };
        const thirtyEightHours = state.shifts.map((shift, index) =>
            index === 0 ? { ...shift, end: "16:30" } : shift);
        const thirtyFiveHours = state.shifts.map((shift, index) =>
            index === 0 ? { ...shift, end: "13:30" } : shift);
        const withTwoHourCorrectiveDeletion = [...thirtyEightHours, twoHourShift];
        const withFiveHourCorrectiveDeletion = [...thirtyFiveHours, fiveHourShift];

        expect(getWeekPersistenceBlockingIssues(
            { ...state, shifts: withTwoHourCorrectiveDeletion },
            thirtyEightHours, "2026-11-02",
        )).toContainEqual(expect.objectContaining({
            message: expect.stringContaining("Overtime is disabled"),
        }));
        expect(getWeekPersistenceBlockingIssues(
            { ...state, shifts: withFiveHourCorrectiveDeletion }, thirtyFiveHours,
            "2026-11-02",
        )).toHaveLength(0);
    });

    it("does not let prohibited overtime in another week block the affected-week transaction", () => {
        const state = overtimeState();
        const otherWeek = state.shifts.map((shift) => ({
            ...shift,
            id: `other-${shift.id}`,
            date: `2026-11-${String(Number(shift.date.slice(-2)) + 7).padStart(2, "0")}`,
        }));
        const affectedWeek = state.shifts.map((shift, index) =>
            index === 0 ? { ...shift, end: "13:30" } : shift);

        expect(getWeekPersistenceBlockingIssues(
            { ...state, shifts: [...affectedWeek, ...otherWeek] },
            [...affectedWeek, ...otherWeek], "2026-11-02",
        )).toHaveLength(0);
    });

    it("deletes a confirmed shift without persisting unrelated working drafts", () => {
        const confirmed = [
            { id: "delete", employeeId: "a", date: "2026-11-03", start: "10:30", end: "15:30" },
            { id: "confirmed", employeeId: "b", date: "2026-11-10", start: "10:30", end: "15:30" },
        ];
        const working = [
            confirmed[0],
            { ...confirmed[1], end: "17:30" },
            { id: "draft", employeeId: "c", date: "2026-11-11", start: "12:00", end: "16:00" },
        ];

        const result = createShiftDeleteTransaction(confirmed, working, "delete");

        expect(result.shiftsToPersist).toEqual([confirmed[1]]);
        expect(result.shiftsAfterDelete).toEqual([working[1], working[2]]);
        expect(result.hasRemainingChanges).toBe(true);
    });

    it("clears dirty state when deleting the only working change", () => {
        const confirmed = [
            { id: "delete", employeeId: "a", date: "2026-11-03", start: "10:30", end: "15:30" },
            { id: "keep", employeeId: "b", date: "2026-11-10", start: "10:30", end: "15:30" },
        ];

        const result = createShiftDeleteTransaction(confirmed, confirmed, "delete");

        expect(result.shiftsToPersist).toEqual([confirmed[1]]);
        expect(result.shiftsAfterDelete).toEqual([confirmed[1]]);
        expect(result.hasRemainingChanges).toBe(false);
    });

    it("derives dirty state independently for each week", () => {
        const confirmed = [
            { id: "first", employeeId: "a", date: "2026-11-03", start: "10:30", end: "15:30" },
            { id: "second", employeeId: "b", date: "2026-11-10", start: "10:30", end: "15:30" },
        ];
        const working = [confirmed[0], { ...confirmed[1], end: "17:30" }];

        expect(weekHasWorkingChanges(confirmed, working, "2026-11-02")).toBe(false);
        expect(weekHasWorkingChanges(confirmed, working, "2026-11-09")).toBe(true);
    });

    it("detects added and deleted shifts within the selected week", () => {
        const confirmed = [
            { id: "deleted", employeeId: "a", date: "2026-11-03", start: "10:30", end: "15:30" },
        ];
        const withAddition = [
            ...confirmed,
            { id: "added", employeeId: "b", date: "2026-11-04", start: "12:00", end: "16:00" },
        ];

        expect(weekHasWorkingChanges(confirmed, withAddition, "2026-11-02")).toBe(true);
        expect(weekHasWorkingChanges(confirmed, [], "2026-11-02")).toBe(true);
    });

    it("discards added, modified, and deleted shifts only in the selected week", () => {
        const confirmed = [
            { id: "restore-modified", employeeId: "a", date: "2026-11-03", start: "10:30", end: "15:30" },
            { id: "restore-deleted", employeeId: "b", date: "2026-11-04", start: "12:00", end: "16:00" },
            { id: "outside", employeeId: "c", date: "2026-11-10", start: "10:30", end: "15:30" },
        ];
        const working = [
            { ...confirmed[0], end: "17:30" },
            { id: "week-added", employeeId: "d", date: "2026-11-05", start: "14:00", end: "18:00" },
            { ...confirmed[2], end: "17:30" },
            { id: "outside-added", employeeId: "e", date: "2026-11-11", start: "12:00", end: "16:00" },
        ];

        const result = createWeekDiscardTransaction(confirmed, working, "2026-11-02");

        expect(result.shiftsAfterDiscard).toEqual([
            working[2],
            working[3],
            confirmed[0],
            confirmed[1],
        ]);
        expect(result.hasRemainingChanges).toBe(true);
    });

    it("clears the dirty result when the selected week contains all working changes", () => {
        const confirmed = [
            { id: "week", employeeId: "a", date: "2026-11-03", start: "10:30", end: "15:30" },
            { id: "outside", employeeId: "b", date: "2026-11-10", start: "10:30", end: "15:30" },
        ];
        const working = [{ ...confirmed[0], end: "17:30" }, confirmed[1]];

        const result = createWeekDiscardTransaction(confirmed, working, "2026-11-02");

        expect(result.shiftsAfterDiscard).toEqual([confirmed[1], confirmed[0]]);
        expect(result.hasRemainingChanges).toBe(false);
    });

    it("builds a week-scoped save without committing unrelated working changes", () => {
        const confirmed = [
            { id: "week", employeeId: "a", date: "2026-11-03", start: "10:30", end: "15:30" },
            { id: "outside", employeeId: "b", date: "2026-11-10", start: "10:30", end: "15:30" },
        ];
        const working = [
            { ...confirmed[0], end: "16:30" },
            { ...confirmed[1], end: "17:30" },
            { id: "outside-draft", employeeId: "c", date: "2026-11-11", start: "12:00", end: "16:00" },
        ];

        const result = createWeekSaveTransaction(confirmed, working, "2026-11-02");

        expect(result.shiftsToPersist).toEqual([
            confirmed[1],
            working[0],
        ]);
        expect(result.hasRemainingChanges).toBe(true);
    });

    it("reports a clean transaction when only the selected week changed", () => {
        const confirmed = [
            { id: "week", employeeId: "a", date: "2026-11-03", start: "10:30", end: "15:30" },
            { id: "outside", employeeId: "b", date: "2026-11-10", start: "10:30", end: "15:30" },
        ];
        const working = [{ ...confirmed[0], end: "16:30" }, confirmed[1]];

        const result = createWeekSaveTransaction(confirmed, working, "2026-11-02");

        expect(result.shiftsToPersist).toEqual([confirmed[1], working[0]]);
        expect(result.hasRemainingChanges).toBe(false);
    });

    it("adds a November week to working Planner state without changing employees or other weeks", () => {
        const state = createInitialPlannerState([
            { id: "prior", employeeId: "a", date: "2026-10-26", start: "10:30", end: "12:30" },
        ]);
        state.selectedYear = 2026;
        state.selectedMonth = 11;
        const employeesBefore = JSON.stringify(state.employees);

        const result = generateDraftForEmptyPlanningWeek(state, "2026-11-02");

        expect(result.outcome).toBe("generated");
        expect(result.state.shifts).toContain(state.shifts[0]);
        expect(result.state.shifts.filter(({ id }) => id !== "prior").every(({ date }) =>
            date >= "2026-11-02" && date <= "2026-11-08",
        )).toBe(true);
        const generated = result.state.shifts.filter(({ id }) => id !== "prior");
        expect(generated.every(({ id }) => id.startsWith("generated-shift-2026-11-02-"))).toBe(true);
        expect(new Set(result.state.shifts.map(({ id }) => id)).size).toBe(result.state.shifts.length);
        expect(planningWeekHasShifts(result.state, "2026-11-02")).toBe(true);
        expect(JSON.stringify(result.state.employees)).toBe(employeesBefore);
    });

    it("produces a generated weekly draft that can pass the week persistence boundary", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const result = generateDraftForEmptyPlanningWeek(state, "2026-11-02");
        const transaction = createWeekSaveTransaction(state.shifts, result.state.shifts, "2026-11-02");
        const blockingIssues = validatePlannerState({ ...result.state, shifts: transaction.shiftsToPersist })
            .filter(isSchedulePersistenceBlockingIssue);

        expect(result.outcome).toBe("generated");
        expect(blockingIssues).toEqual([]);
        expect(transaction.hasRemainingChanges).toBe(false);
    });

    it("does not replace or modify a week that already contains a shift", () => {
        const existing = {
            id: "existing",
            employeeId: "a",
            date: "2026-11-04",
            start: "10:30",
            end: "12:30",
        };
        const state = createInitialPlannerState([existing]);
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const result = generateDraftForEmptyPlanningWeek(state, "2026-11-02");

        expect(result).toEqual({ state, outcome: "blocked" });
        expect(result.state.shifts).toEqual([existing]);
    });

    it("blocks automatic generation for a week with unresolved public holiday entitlement", () => {
        const state = createInitialPlannerState();
        state.calendarEvents = [{
            id: "holiday", date: "2026-11-04", name: "Public holiday",
            classification: "public-holiday",
        }];
        state.publicHolidayCredits = state.employees.filter(({ status }) => status === "active")
            .map((employee, index) => ({
                id: `credit-${index}`, employeeId: employee.id,
                date: "2026-11-04", creditMinutes: null,
            }));

        expect(generateDraftForEmptyPlanningWeek(state, "2026-11-02"))
            .toEqual({ state, outcome: "unresolved-holiday" });
        expect(state.shifts).toEqual([]);
    });

    it("renders generated shifts with the same weekly adjustment interactions", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const result = generateDraftForEmptyPlanningWeek(state, "2026-11-02");
        expect(result.outcome).toBe("generated");
        const generated = result.state.shifts.find(({ date }) =>
            date >= "2026-11-02" && date <= "2026-11-08");
        expect(generated).toBeDefined();

        const html = renderWeeklyWorkspace(result.state, "2026-11-02");
        expect(html).toContain(`class="weekly-mini-shift" data-edit-week-shift="${generated!.id}"`);
        expect(html).toContain('data-week-resize="start"');
        expect(html).toContain('data-week-resize="end"');
        expect(html).not.toContain("weekly-mini-shift--generated");
    });

    it("does not create state when configuration produces no shifts", () => {
        const state = createInitialPlannerState([], []);
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const result = generateDraftForEmptyPlanningWeek(state, "2026-11-02");

        expect(result).toEqual({ state, outcome: "no-result" });
        expect(result.state.shifts).toEqual([]);
    });

    it("treats a cross-month planning week as one complete generation boundary", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 11;

        const result = generateDraftForEmptyPlanningWeek(state, "2026-11-30");

        expect(result.outcome).toBe("generated");
        expect(result.state.shifts.some(({ date }) => date.startsWith("2026-11-"))).toBe(true);
        expect(result.state.shifts.some(({ date }) => date.startsWith("2026-12-"))).toBe(true);
        expect(result.state.shifts.every(({ date }) => date >= "2026-11-30" && date <= "2026-12-06"))
            .toBe(true);
    });
});
