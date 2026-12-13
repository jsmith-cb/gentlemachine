import { DEFAULT_STORE_HOURS } from "../services/storeHoursService";
import { DEFAULT_SOFT_RULE_SETTINGS } from "../services/softRulesService";
import {
    DEFAULT_MAXIMUM_SCHEDULED_MINUTES_PER_DAY,
    DEFAULT_MINIMUM_SCHEDULED_MINUTES_PER_DAY,
} from "../services/schedulingPolicyService";
import { DEFAULT_BREAK_POLICY } from "../services/breakPolicyService";

import type {
    BreakRule,
    BusinessCalendarEvent,
    BusinessOperatingException,
    EmployeePublicHolidayCredit,
    Employee,
    PlannerState,
    Shift,
    StoreHours,
    SoftRuleSettings,
    SicknessPeriod,
    VacationPeriod,
} from "../types/planning";

export const STORE_HOURS: StoreHours = DEFAULT_STORE_HOURS;

export const BREAK_RULES: BreakRule[] = [
    ...DEFAULT_BREAK_POLICY.rules.map((rule) => ({ ...rule })).reverse(),
];

const MONDAY_TO_SATURDAY = [
    1,
    2,
    3,
    4,
    5,
    6,
];

const MONDAY_TO_FRIDAY = [
    1,
    2,
    3,
    4,
    5,
];

export const EMPLOYEES: Employee[] = [
    {
        id: "a",
        employeeNumber: "a",
        status: "active",
        firstName: "Employee",
        lastName: "A",
        weeklyTargetMinutes: 35 * 60,
        allowOvertime: true,
        maxDaysPerWeek: 5,
        availability: {
            days: MONDAY_TO_SATURDAY,
        },
    },
    {
        id: "b",
        employeeNumber: "b",
        status: "active",
        firstName: "Employee",
        lastName: "B",
        weeklyTargetMinutes: 20 * 60,
        allowOvertime: true,
        maxDaysPerWeek: 5,
        availability: {
            days: MONDAY_TO_SATURDAY,
        },
    },
    {
        id: "c",
        employeeNumber: "c",
        status: "active",
        firstName: "Employee",
        lastName: "C",
        weeklyTargetMinutes: 15 * 60,
        allowOvertime: true,
        maxDaysPerWeek: 5,
        availability: {
            days: MONDAY_TO_FRIDAY,
            earliestStart: "09:00",
            latestEnd: "15:30",
        },
    },
    {
        id: "d",
        employeeNumber: "d",
        status: "active",
        firstName: "Employee",
        lastName: "D",
        weeklyTargetMinutes: 15 * 60,
        allowOvertime: true,
        maxDaysPerWeek: 5,
        availability: {
            days: MONDAY_TO_SATURDAY,
        },
    },
    {
        id: "e",
        employeeNumber: "e",
        status: "active",
        firstName: "Employee",
        lastName: "E",
        weeklyTargetMinutes: 5 * 60,
        allowOvertime: true,
        maxDaysPerWeek: 1,
        availability: {
            days: [6],
        },
    },
];

export function createInitialPlannerState(
    providedShifts?: Shift[],
    providedEmployees?: Employee[],
    providedVacations?: VacationPeriod[],
    providedStoreHours: StoreHours = DEFAULT_STORE_HOURS,
    providedSoftRules: SoftRuleSettings = DEFAULT_SOFT_RULE_SETTINGS,
    providedSicknesses: SicknessPeriod[] = [],
    minimumScheduledMinutesPerDay = DEFAULT_MINIMUM_SCHEDULED_MINUTES_PER_DAY,
    maximumScheduledMinutesPerDay = DEFAULT_MAXIMUM_SCHEDULED_MINUTES_PER_DAY,
    providedBreakPolicy = DEFAULT_BREAK_POLICY,
    providedCalendarEvents: BusinessCalendarEvent[] = [],
    providedOperatingExceptions: BusinessOperatingException[] = [],
    providedPublicHolidayCredits: EmployeePublicHolidayCredit[] = [],
): PlannerState {
    const now = new Date();

    return {
        selectedYear: now.getFullYear(),
        selectedMonth: now.getMonth() + 1,
        storeHours: providedStoreHours,
        softRules: providedSoftRules,
        minimumScheduledMinutesPerDay,
        maximumScheduledMinutesPerDay,
        breakPolicy: providedBreakPolicy,
        employees: providedEmployees ?? EMPLOYEES,
        shifts: providedShifts ?? [],
        vacations: providedVacations ?? [],
        sicknesses: providedSicknesses,
        calendarEvents: providedCalendarEvents,
        publicHolidayCredits: providedPublicHolidayCredits,
        operatingExceptions: providedOperatingExceptions,
    };
}
