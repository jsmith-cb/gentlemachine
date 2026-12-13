import type {
    BreakPolicy,
    BusinessCalendarEvent,
    BusinessOperatingException,
    Employee,
    Shift,
    SoftRuleSettings,
    StoreHours,
    SicknessPeriod,
    VacationPeriod,
} from "../types/planning";

export interface CrewWorkspaceIdentity {
    readonly id: string;
    readonly name: string;
}

export interface CrewBusinessSettings {
    readonly storeHours: StoreHours;
    readonly softRules: SoftRuleSettings;
    readonly minimumScheduledMinutesPerDay: number;
    readonly maximumScheduledMinutesPerDay: number;
    readonly breakPolicy: BreakPolicy;
}

export interface CrewWorkspaceData {
    readonly workspace: CrewWorkspaceIdentity;
    readonly employees: readonly Employee[];
    readonly shifts: readonly Shift[];
    readonly vacations: readonly VacationPeriod[];
    readonly sicknesses: readonly SicknessPeriod[];
    readonly calendarEvents: readonly BusinessCalendarEvent[];
    readonly operatingExceptions: readonly BusinessOperatingException[];
    readonly settings: CrewBusinessSettings;
}

export interface CrewRepository {
    readonly businessId: string;

    loadWorkspace(): Promise<CrewWorkspaceData>;
    saveEmployee(employee: Employee): Promise<void>;
    saveVacation(vacation: VacationPeriod): Promise<void>;
    deleteVacation(vacationId: string): Promise<void>;
    replaceShifts(shifts: readonly Shift[]): Promise<void>;
    saveBusinessSettings(settings: CrewBusinessSettings): Promise<void>;
    saveCalendarEvent(event: BusinessCalendarEvent): Promise<void>;
    deleteCalendarEvent(eventId: string): Promise<void>;
    saveOperatingException(exception: BusinessOperatingException): Promise<void>;
    deleteOperatingException(exceptionId: string): Promise<void>;
}

export class CrewRepositoryError extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = "CrewRepositoryError";
    }
}
