export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type StoreOperatingDay = {
    dayOfWeek: Weekday;
    isOpen: true;
    openTime: string;
    closeTime: string;
} | {
    dayOfWeek: Weekday;
    isOpen: false;
};

export interface StoreHours {
    days: StoreOperatingDay[];
}

export type BusinessCalendarEventClassification = "public-holiday" | "business-event";

export interface BusinessCalendarEvent {
    id: string;
    date: string;
    name: string;
    classification: BusinessCalendarEventClassification;
}

export interface EmployeePublicHolidayCredit {
    id: string;
    employeeId: string;
    date: string;
    /** NULL means the employee/date is applicable but still unresolved. */
    creditMinutes: number | null;
    confirmedAt?: string;
    confirmedBy?: string;
}

export type BusinessOperatingException = {
    id: string;
    date: string;
    status: "standard" | "closed";
} | {
    id: string;
    date: string;
    status: "custom";
    openTime: string;
    closeTime: string;
};

export interface SoftRuleSettings {
    oneWeekendOffPerMonth: boolean;
}

export type ContractualContributionMode = "include-breaks" | "exclude-breaks";

export interface BreakPolicyRule {
    minimumShiftMinutes: number;
    breakMinutes: number;
}

export interface BreakPolicy {
    contractualContributionMode: ContractualContributionMode;
    rules: BreakPolicyRule[];
}

export interface EmployeeAvailability {
    days: number[];
    earliestStart?: string;
    latestEnd?: string;
    dayHours?: Record<number, {
        earliestStart?: string;
        latestEnd?: string;
    }>;
}

export interface Employee {
    /** Immutable Crew-owned identity referenced by shifts and vacations. */
    id: string;
    /** Merchant-facing identifier; never used as a domain reference. */
    employeeNumber: string;
    status: "active" | "inactive";
    firstName: string;
    lastName: string;
    email?: string;
    telephoneNumber?: string;
    weeklyTargetMinutes: number;
    /** Whether explicit manager actions may exceed the vacation-adjusted weekly target. */
    allowOvertime: boolean;
    /** Optional employee override constrained by the authoritative business scheduling policy. */
    maximumScheduledMinutesPerDay?: number;
    maxDaysPerWeek: number;
    availability: EmployeeAvailability;
}

export interface Shift {
    id: string;
    employeeId: string;
    date: string;
    start: string;
    end: string;
}

export interface VacationPeriod {
    id: string;
    employeeId: string;
    startDate: string;
    endDate: string;
}
export interface SicknessPeriod { id: string; employeeId: string; startDate: string; endDate: string; }

export interface BreakRule {
    minimumShiftMinutes: number;
    breakMinutes: number;
}

export interface PlannerState {
    selectedYear: number;
    selectedMonth: number;
    storeHours: StoreHours;
    softRules: SoftRuleSettings;
    /** Business scheduling boundaries measured in full scheduled minutes per worked employee-day. */
    minimumScheduledMinutesPerDay: number;
    maximumScheduledMinutesPerDay: number;
    breakPolicy: BreakPolicy;
    calendarEvents: BusinessCalendarEvent[];
    publicHolidayCredits: EmployeePublicHolidayCredit[];
    operatingExceptions: BusinessOperatingException[];
    employees: Employee[];
    shifts: Shift[];
    vacations: VacationPeriod[];
    sicknesses: SicknessPeriod[];
}

export interface EmployeeMonthSummary {
    employeeId: string;
    scheduledMinutes: number;
    contractualContributionMinutes: number;
    shiftContractualContributionMinutes?: number;
    publicHolidayCreditMinutes?: number;
    holidayResolutionStatus?: "resolved" | "unresolved";
    daysWorked: number;
    saturdaysWorked: number;
}

export interface EmployeeWeekSummary {
    employeeId: string;
    weekStart: string;
    weekEnd: string;
    scheduledMinutes: number;
    contractualContributionMinutes: number;
    shiftContractualContributionMinutes?: number;
    publicHolidayCreditMinutes?: number;
    holidayResolutionStatus?: "resolved" | "unresolved";
    targetMinutes: number;
    differenceMinutes: number;
    daysWorked: number;
    partialMonthWeek: boolean;
}

export interface CoverageGap {
    date: string;
    start: string;
    end: string;
}

export type ValidationSeverity =
    | "error"
    | "warning";

export type ValidationCategory =
    | "shift"
    | "availability"
    | "coverage"
    | "hours"
    | "soft-rule";

export interface ValidationIssue {
    severity: ValidationSeverity;
    category: ValidationCategory;
    message: string;
    employeeId?: string;
    date?: string;
    /** Monday date for conditions that apply to an employee/week rather than one shift date. */
    weekStart?: string;
}
