import { describe, expect, it } from "vitest";
import type {
    CrewBusinessSettings,
    CrewRepository,
    CrewWorkspaceData,
} from "../repositories/CrewRepository";
import type {
    BusinessCalendarEvent,
    BusinessOperatingException,
    Employee,
    Shift,
    VacationPeriod,
} from "../types/planning";
import { DEFAULT_SOFT_RULE_SETTINGS } from "../services/softRulesService";
import { DEFAULT_STORE_HOURS } from "../services/storeHoursService";
import { DEFAULT_BREAK_POLICY } from "../services/breakPolicyService";
import { CrewApplicationStore } from "./CrewApplicationStore";
import { createInitialPlannerState } from "./plannerState";
import {
    createWeekSaveTransaction,
    generateDraftForEmptyPlanningWeek,
    weekHasWorkingChanges,
} from "../pages/PlannerPage";
import { renderPlannerCalendar } from "../pages/PlannerCalendar";

const WORKSPACE: CrewWorkspaceData = {
    workspace: { id: "business-1", name: "Test Business" },
    employees: [],
    shifts: [],
    vacations: [],
    sicknesses: [],
    calendarEvents: [],
    operatingExceptions: [],
    publicHolidayCredits: [],
    settings: {
        storeHours: DEFAULT_STORE_HOURS,
        softRules: DEFAULT_SOFT_RULE_SETTINGS,
        minimumScheduledMinutesPerDay: 120,
        maximumScheduledMinutesPerDay: 480,
        breakPolicy: DEFAULT_BREAK_POLICY,
    },
};

class FakeRepository implements CrewRepository {
    readonly businessId = "business-1";
    workspace = structuredClone(WORKSPACE);
    employeeFailure: Error | null = null;
    shiftFailure: Error | null = null;
    pendingLoad: Promise<CrewWorkspaceData> | null = null;
    savedEmployee: Employee | null = null;
    savedVacation: VacationPeriod | null = null;
    deletedVacationId: string | null = null;
    replacedShifts: readonly Shift[] | null = null;
    savedSettings: CrewBusinessSettings | null = null;

    async loadWorkspace(): Promise<CrewWorkspaceData> {
        return this.pendingLoad ?? structuredClone(this.workspace);
    }

    async saveEmployee(employee: Employee): Promise<void> {
        if (this.employeeFailure) throw this.employeeFailure;
        this.savedEmployee = structuredClone(employee);
    }

    async saveVacation(vacation: VacationPeriod): Promise<void> {
        this.savedVacation = structuredClone(vacation);
    }
    async deleteVacation(vacationId: string): Promise<void> {
        this.deletedVacationId = vacationId;
    }
    async replaceShifts(shifts: readonly Shift[]): Promise<void> {
        if (this.shiftFailure) throw this.shiftFailure;
        if (new Set(shifts.map(({ id }) => id)).size !== shifts.length) {
            throw new Error('duplicate key value violates unique constraint "shifts_pkey"');
        }
        this.replacedShifts = structuredClone(shifts);
        this.workspace = { ...this.workspace, shifts: structuredClone(shifts) };
    }
    async saveBusinessSettings(settings: CrewBusinessSettings): Promise<void> {
        this.savedSettings = structuredClone(settings);
    }
    async saveCalendarEvent(event: BusinessCalendarEvent): Promise<void> {
        this.workspace = { ...this.workspace, calendarEvents: [
            ...this.workspace.calendarEvents.filter(({ id }) => id !== event.id),
            structuredClone(event),
        ] };
    }
    async deleteCalendarEvent(eventId: string): Promise<void> {
        this.workspace = { ...this.workspace, calendarEvents: this.workspace.calendarEvents.filter(({ id }) => id !== eventId) };
    }
    async deleteCalendarEventAndApplicability(eventId: string): Promise<void> {
        await this.deleteCalendarEvent(eventId);
    }
    async savePublicHolidayCreditResolutions(
        _date: string, _resolutions: readonly { employeeId: string; creditMinutes: number | null }[],
    ): Promise<void> {}
    async saveOperatingException(exception: BusinessOperatingException): Promise<void> {
        this.workspace = { ...this.workspace, operatingExceptions: [
            ...this.workspace.operatingExceptions.filter(({ date }) => date !== exception.date),
            structuredClone(exception),
        ] };
    }
    async deleteOperatingException(exceptionId: string): Promise<void> {
        this.workspace = { ...this.workspace, operatingExceptions: this.workspace.operatingExceptions
            .filter(({ id }) => id !== exceptionId) };
    }
}

describe("CrewApplicationStore", () => {
    it("loads validated canonical workspace state", async () => {
        const store = new CrewApplicationStore(new FakeRepository());
        await store.load();

        expect(store.getState()).toEqual({ status: "ready", data: WORKSPACE });
    });

    it("does not present a failed write as successful state", async () => {
        const repository = new FakeRepository();
        repository.employeeFailure = new Error("write failed");
        const store = new CrewApplicationStore(repository);
        await store.load();
        const before = structuredClone(store.getState());
        const employee: Employee = {
            id: "10000000-0000-4000-8000-000000000001",
            employeeNumber: "A-1",
            status: "active",
            firstName: "Alex",
            lastName: "Example",
            weeklyTargetMinutes: 1200,
            allowOvertime: true,
            maxDaysPerWeek: 5,
            availability: { days: [1, 2, 3, 4, 5] },
        };

        await expect(store.saveEmployee(employee)).rejects.toThrow("write failed");
        expect(store.getState()).toEqual(before);
    });

    it("persists canonical domain mutations before updating application state", async () => {
        const repository = new FakeRepository();
        const store = new CrewApplicationStore(repository);
        await store.load();
        const employee: Employee = {
            id: "10000000-0000-4000-8000-000000000001",
            employeeNumber: "A-1",
            status: "active",
            firstName: "Alex",
            lastName: "Example",
            weeklyTargetMinutes: 1200,
            allowOvertime: false,
            maxDaysPerWeek: 5,
            availability: { days: [1, 2, 3, 4, 5] },
        };
        const vacation: VacationPeriod = {
            id: "20000000-0000-4000-8000-000000000001",
            employeeId: employee.id,
            startDate: "2026-10-12",
            endDate: "2026-10-16",
        };
        const shift: Shift = {
            id: "shift-1",
            employeeId: employee.id,
            date: "2026-10-19",
            start: "10:30",
            end: "16:30",
        };
        const settings: CrewBusinessSettings = {
            storeHours: DEFAULT_STORE_HOURS,
            softRules: { oneWeekendOffPerMonth: true },
            minimumScheduledMinutesPerDay: 240,
            maximumScheduledMinutesPerDay: 480,
            breakPolicy: DEFAULT_BREAK_POLICY,
        };

        await store.saveEmployee(employee);
        expect(store.getReadyData().employees.find(({ id }) => id === employee.id)?.allowOvertime)
            .toBe(false);
        await store.saveVacation(vacation);
        await store.replaceShifts([shift]);
        await store.saveBusinessSettings(settings);

        expect(repository.savedEmployee).toEqual(employee);
        expect(repository.savedVacation).toEqual(vacation);
        expect(repository.replacedShifts).toEqual([shift]);
        expect(repository.savedSettings).toEqual(settings);
        expect(store.getReadyData()).toMatchObject({
            employees: [employee], vacations: [vacation], shifts: [shift], settings,
        });

        await store.deleteVacation(vacation.id);
        expect(repository.deletedVacationId).toBe(vacation.id);
        expect(store.getReadyData().vacations).toEqual([]);
    });

    it("does not accept proposed shift state when atomic persistence fails", async () => {
        const repository = new FakeRepository();
        repository.shiftFailure = new Error("atomic replacement failed");
        const store = new CrewApplicationStore(repository);
        await store.load();
        const before = store.getReadyData();

        await expect(store.replaceShifts([{
            id: "shift-1",
            employeeId: "10000000-0000-4000-8000-000000000001",
            date: "2026-10-19",
            start: "10:30",
            end: "16:30",
        }])).rejects.toThrow("atomic replacement failed");

        expect(store.getReadyData()).toEqual(before);
    });

    it("persists a generated week, clears its dirty state, and retains it after reload", async () => {
        const repository = new FakeRepository();
        const plannerState = createInitialPlannerState();
        const employeeId = plannerState.employees[0]!.id;
        const existingGeneratedShifts = Array.from({ length: 64 }, (_, index) => ({
            id: `generated-shift-2026-11-${index + 1}`,
            employeeId,
            date: "2026-11-01",
            start: "10:30",
            end: "12:30",
        }));
        plannerState.shifts = existingGeneratedShifts;
        repository.workspace = {
            ...repository.workspace,
            employees: structuredClone(plannerState.employees),
            shifts: structuredClone(existingGeneratedShifts),
        };
        const store = new CrewApplicationStore(repository);
        await store.load();
        plannerState.selectedYear = 2026;
        plannerState.selectedMonth = 11;

        const generated = generateDraftForEmptyPlanningWeek(plannerState, "2026-11-02");
        expect(generated.state.shifts.filter(({ date }) => date >= "2026-11-02")
            .every(({ id }) => id.startsWith("generated-shift-2026-11-02-"))).toBe(true);
        const transaction = createWeekSaveTransaction(
            plannerState.shifts, generated.state.shifts, "2026-11-02",
        );
        await store.replaceShifts(transaction.shiftsToPersist);
        const confirmed = store.getReadyData().shifts;

        expect(weekHasWorkingChanges(confirmed, generated.state.shifts, "2026-11-02")).toBe(false);
        expect(confirmed).toEqual(generated.state.shifts);

        const reloadedStore = new CrewApplicationStore(repository);
        await reloadedStore.load();
        expect(reloadedStore.getReadyData().shifts).toEqual(generated.state.shifts);
    });

    it("retains a failed generated-week draft and renders the persistence failure", async () => {
        const repository = new FakeRepository();
        const store = new CrewApplicationStore(repository);
        await store.load();
        const plannerState = createInitialPlannerState();
        plannerState.selectedYear = 2026;
        plannerState.selectedMonth = 11;
        const generated = generateDraftForEmptyPlanningWeek(plannerState, "2026-11-02");
        const transaction = createWeekSaveTransaction(
            plannerState.shifts, generated.state.shifts, "2026-11-02",
        );
        repository.shiftFailure = new Error("The generated week could not be saved.");

        await expect(store.replaceShifts(transaction.shiftsToPersist))
            .rejects.toThrow("The generated week could not be saved.");

        const confirmed = store.getReadyData().shifts;
        expect(confirmed).toEqual([]);
        expect(weekHasWorkingChanges(confirmed, generated.state.shifts, "2026-11-02")).toBe(true);
        const html = renderPlannerCalendar(
            generated.state, null, [], false, [], null, null,
            { dirty: true, hardErrorCount: 0, feedback: repository.shiftFailure.message },
        );
        expect(html).toContain("The generated week could not be saved.");
    });

    it("reconciles superseded vacations from canonical repository state", async () => {
        const repository = new FakeRepository();
        const oldVacation: VacationPeriod = {
            id: "20000000-0000-4000-8000-000000000001",
            employeeId: "10000000-0000-4000-8000-000000000001",
            startDate: "2026-10-05",
            endDate: "2026-10-05",
        };
        const replacement: VacationPeriod = {
            id: "20000000-0000-4000-8000-000000000002",
            employeeId: oldVacation.employeeId,
            startDate: "2026-10-02",
            endDate: "2026-10-07",
        };
        repository.workspace = { ...repository.workspace, vacations: [oldVacation] };
        const store = new CrewApplicationStore(repository);
        await store.load();
        repository.workspace = { ...repository.workspace, vacations: [replacement] };

        await store.refreshVacations();

        expect(store.getReadyData().vacations).toEqual([replacement]);
    });

    it("reconciles an ordinary approval from canonical repository state", async () => {
        const repository = new FakeRepository();
        const vacation: VacationPeriod = {
            id: "20000000-0000-4000-8000-000000000003",
            employeeId: "10000000-0000-4000-8000-000000000001",
            startDate: "2026-11-02",
            endDate: "2026-11-03",
        };
        const store = new CrewApplicationStore(repository);
        await store.load();
        repository.workspace = { ...repository.workspace, vacations: [vacation] };

        await store.refreshVacations();

        expect(store.getReadyData().vacations).toEqual([vacation]);
    });

    it("reconciles canonical sickness without changing vacation state", async () => {
        const repository = new FakeRepository();
        const store = new CrewApplicationStore(repository);
        await store.load();
        const sickness = { id: "sick-1", employeeId: "employee-1", startDate: "2026-10-05", endDate: "2026-10-05" };
        repository.workspace = { ...repository.workspace, sicknesses: [sickness] };
        await store.refreshSicknesses();
        expect(store.getReadyData().sicknesses).toEqual([sickness]);
        expect(store.getReadyData().vacations).toEqual([]);
    });

    it("ignores a late load after the authenticated workspace is invalidated", async () => {
        const repository = new FakeRepository();
        let resolveLoad: ((value: CrewWorkspaceData) => void) | undefined;
        repository.pendingLoad = new Promise((resolve) => {
            resolveLoad = resolve;
        });
        const store = new CrewApplicationStore(repository);

        const loading = store.load();
        store.invalidate();
        resolveLoad?.(structuredClone(WORKSPACE));
        await loading;

        expect(store.getState()).toEqual({ status: "idle" });
    });
});
