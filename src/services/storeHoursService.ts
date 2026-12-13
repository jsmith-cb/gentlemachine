import { isValidTime } from "./availabilityService";

import type {
    BusinessCalendarEvent,
    BusinessOperatingException,
    StoreHours,
    StoreOperatingDay,
    Weekday,
} from "../types/planning";

export const DEFAULT_STORE_HOURS: StoreHours = {
    days: [
        { dayOfWeek: 1, isOpen: true, openTime: "10:30", closeTime: "20:30" },
        { dayOfWeek: 2, isOpen: true, openTime: "10:30", closeTime: "20:30" },
        { dayOfWeek: 3, isOpen: true, openTime: "10:30", closeTime: "20:30" },
        { dayOfWeek: 4, isOpen: true, openTime: "10:30", closeTime: "20:30" },
        { dayOfWeek: 5, isOpen: true, openTime: "10:30", closeTime: "20:30" },
        { dayOfWeek: 6, isOpen: true, openTime: "10:30", closeTime: "20:30" },
        { dayOfWeek: 0, isOpen: false },
    ],
};

export function isValidStoreHours(value: unknown): value is StoreHours {
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        !("days" in value) || !Array.isArray(value.days) || value.days.length !== 7) return false;
    const seen = new Set<number>();
    for (const candidate of value.days) {
        if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return false;
        const day = candidate as Record<string, unknown>;
        if (!Number.isInteger(day.dayOfWeek) || Number(day.dayOfWeek) < 0 ||
            Number(day.dayOfWeek) > 6 || seen.has(Number(day.dayOfWeek)) ||
            typeof day.isOpen !== "boolean") return false;
        seen.add(Number(day.dayOfWeek));
        if (day.isOpen) {
            if (typeof day.openTime !== "string" || typeof day.closeTime !== "string" ||
                !isValidTime(day.openTime) || !isValidTime(day.closeTime) ||
                day.openTime >= day.closeTime) return false;
        } else if (day.openTime !== undefined || day.closeTime !== undefined) {
            return false;
        }
    }
    return seen.size === 7;
}

export function getOperatingDay(
    storeHours: StoreHours,
    dayOfWeek: number,
): StoreOperatingDay | null {
    return storeHours.days.find((day) => day.dayOfWeek === dayOfWeek) ?? null;
}

export function getOperatingHoursForDate(
    storeHours: StoreHours,
    date: string,
    operatingExceptions: readonly BusinessOperatingException[] = [],
): { open: string; close: string } | null {
    const exception = operatingExceptions.find((candidate) => candidate.date === date);
    if (exception?.status === "closed") return null;
    if (exception?.status === "custom") {
        return { open: exception.openTime, close: exception.closeTime };
    }
    const [year, month, dayOfMonth] = date.split("-").map(Number);
    const dayOfWeek = new Date(Date.UTC(year, month - 1, dayOfMonth)).getUTCDay();
    const day = getOperatingDay(storeHours, dayOfWeek);
    return day?.isOpen ? { open: day.openTime, close: day.closeTime } : null;
}

export function getCalendarEventsForDate(
    events: readonly BusinessCalendarEvent[],
    date: string,
): BusinessCalendarEvent[] {
    return events.filter((event) => event.date === date)
        .sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
}

export function weekContainsUnresolvedPublicHoliday(
    events: readonly BusinessCalendarEvent[],
    weekStart: string,
): boolean {
    const weekEnd = addDays(weekStart, 6);
    return events.some((event) => event.classification === "public-holiday" &&
        event.date >= weekStart && event.date <= weekEnd);
}

export function getVisibleDatesForWeek(
    storeHours: StoreHours,
    operatingExceptions: readonly BusinessOperatingException[],
    events: readonly BusinessCalendarEvent[],
    weekStart: string,
): string[] {
    return Array.from({ length: 7 }, (_, offset) => addDays(weekStart, offset))
        .filter((date) => {
            const day = getOperatingDay(storeHours, getUtcDay(date));
            return Boolean(day?.isOpen) ||
                operatingExceptions.some((exception) => exception.date === date) ||
                events.some((event) => event.date === date);
        });
}

export function isValidBusinessCalendarEvent(value: unknown): value is BusinessCalendarEvent {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const event = value as Record<string, unknown>;
    return typeof event.id === "string" && event.id.trim() !== "" &&
        isValidDateKey(event.date) && typeof event.name === "string" && event.name.trim() !== "" &&
        (event.classification === "public-holiday" || event.classification === "business-event");
}

export function isValidBusinessOperatingException(
    value: unknown,
): value is BusinessOperatingException {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const exception = value as Record<string, unknown>;
    if (typeof exception.id !== "string" || !exception.id.trim() || !isValidDateKey(exception.date) ||
        (exception.status !== "standard" && exception.status !== "closed" && exception.status !== "custom")) {
        return false;
    }
    if (exception.status !== "custom") {
        return exception.openTime === undefined && exception.closeTime === undefined;
    }
    return typeof exception.openTime === "string" && typeof exception.closeTime === "string" &&
        isValidTime(exception.openTime) && isValidTime(exception.closeTime) &&
        exception.openTime < exception.closeTime;
}

function addDays(date: string, amount: number): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
}

function getUtcDay(date: string): number {
    return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function isValidDateKey(value: unknown): value is string {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function getOpenOperatingDays(storeHours: StoreHours): Weekday[] {
    return storeHours.days
        .filter((day): day is Extract<StoreOperatingDay, { isOpen: true }> => day.isOpen)
        .map(({ dayOfWeek }) => dayOfWeek)
        .sort((left, right) => ((left + 6) % 7) - ((right + 6) % 7));
}

export function cloneStoreHours(storeHours: StoreHours): StoreHours {
    return { days: storeHours.days.map((day) => ({ ...day })) };
}
