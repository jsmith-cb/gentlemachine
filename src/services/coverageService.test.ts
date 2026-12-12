import { describe, expect, it } from "vitest";
import { createInitialPlannerState } from "../state/plannerState";
import { cloneStoreHours, DEFAULT_STORE_HOURS } from "./storeHoursService";
import {
    getCoverageAssessmentForDates,
    getCoverageGapsForDate,
    getStaffingProfileForDates,
} from "./coverageService";

describe("coverage uses authoritative Store Hours", () => {
    it("uses the configured interval and ignores closed days", () => {
        const storeHours = cloneStoreHours(DEFAULT_STORE_HOURS);
        storeHours.days = storeHours.days.map((day) => day.dayOfWeek === 1
            ? { dayOfWeek: 1, isOpen: true, openTime: "09:00", closeTime: "18:00" }
            : day.dayOfWeek === 3
                ? { dayOfWeek: 3, isOpen: false }
                : day);
        const state = createInitialPlannerState([], undefined, [], storeHours);

        expect(getCoverageGapsForDate(state, "2026-09-21")).toEqual([{
            date: "2026-09-21",
            start: "09:00",
            end: "18:00",
        }]);
        expect(getCoverageGapsForDate(state, "2026-09-23")).toEqual([]);
    });

    it("counts missing staff-minutes without allowing overlapping excess to conceal gaps", () => {
        const storeHours = cloneStoreHours(DEFAULT_STORE_HOURS);
        storeHours.days = storeHours.days.map((day) => day.dayOfWeek === 1
            ? { dayOfWeek: 1, isOpen: true, openTime: "09:00", closeTime: "17:00" }
            : { dayOfWeek: day.dayOfWeek, isOpen: false });
        const state = createInitialPlannerState([
            { id: "a", employeeId: "a", date: "2026-09-21", start: "09:00", end: "13:00" },
            { id: "b", employeeId: "b", date: "2026-09-21", start: "09:00", end: "13:00" },
        ], undefined, [], storeHours);

        expect(getCoverageAssessmentForDates(state, ["2026-09-21"])).toMatchObject({
            requiredStaffMinutes: 480,
            fulfilledStaffMinutes: 240,
            shortfallStaffMinutes: 240,
            coveragePercent: 50,
            fullyCoveredDays: 0,
            attentionDays: 1,
        });
    });

    it("combines adjacent employee coverage into a fully covered day", () => {
        const storeHours = cloneStoreHours(DEFAULT_STORE_HOURS);
        storeHours.days = storeHours.days.map((day) => day.dayOfWeek === 1
            ? { dayOfWeek: 1, isOpen: true, openTime: "09:00", closeTime: "17:00" }
            : { dayOfWeek: day.dayOfWeek, isOpen: false });
        const state = createInitialPlannerState([
            { id: "a", employeeId: "a", date: "2026-09-21", start: "09:00", end: "12:00" },
            { id: "b", employeeId: "b", date: "2026-09-21", start: "12:00", end: "17:00" },
        ], undefined, [], storeHours);

        expect(getCoverageAssessmentForDates(state, ["2026-09-21"])).toMatchObject({
            coveragePercent: 100,
            shortfallStaffMinutes: 0,
            fullyCoveredDays: 1,
            attentionDays: 0,
        });
    });

    it("profiles changing concurrency and counts distinct employees across overlapping shifts", () => {
        const storeHours = cloneStoreHours(DEFAULT_STORE_HOURS);
        storeHours.days = storeHours.days.map((day) => day.dayOfWeek === 1
            ? { dayOfWeek: 1, isOpen: true, openTime: "09:00", closeTime: "13:00" }
            : { dayOfWeek: day.dayOfWeek, isOpen: false });
        const state = createInitialPlannerState([
            { id: "a-one", employeeId: "a", date: "2026-09-21", start: "09:00", end: "12:00" },
            { id: "a-overlap", employeeId: "a", date: "2026-09-21", start: "10:00", end: "11:00" },
            { id: "b", employeeId: "b", date: "2026-09-21", start: "10:00", end: "11:00" },
        ], undefined, [], storeHours);

        const profile = getStaffingProfileForDates(state, ["2026-09-21"]);

        expect(profile.peakConcurrentEmployees).toBe(2);
        expect(profile.daily[0]).toMatchObject({
            open: "09:00", close: "13:00", peakConcurrentEmployees: 2, scheduledMinutes: 300,
        });
        expect(profile.daily[0]!.intervals.find(({ start }) => start === "09:00"))
            .toMatchObject({ employeeCount: 1, hasShortfall: false });
        expect(profile.daily[0]!.intervals.find(({ start }) => start === "10:00"))
            .toMatchObject({ employeeCount: 2, hasShortfall: false });
        expect(profile.daily[0]!.intervals.find(({ start }) => start === "12:00"))
            .toMatchObject({ employeeCount: 0, hasShortfall: true });
    });

    it("represents empty days and differing operating hours on one shared scale", () => {
        const storeHours = cloneStoreHours(DEFAULT_STORE_HOURS);
        storeHours.days = storeHours.days.map((day) => day.dayOfWeek === 1
            ? { dayOfWeek: 1, isOpen: true, openTime: "09:00", closeTime: "12:00" }
            : day.dayOfWeek === 2
                ? { dayOfWeek: 2, isOpen: true, openTime: "11:00", closeTime: "17:00" }
                : { dayOfWeek: day.dayOfWeek, isOpen: false });
        const state = createInitialPlannerState([
            { id: "a", employeeId: "a", date: "2026-09-21", start: "09:00", end: "12:00" },
            { id: "b", employeeId: "b", date: "2026-09-21", start: "09:00", end: "12:00" },
        ], undefined, [], storeHours);

        const profile = getStaffingProfileForDates(state, ["2026-09-21", "2026-09-22"]);

        expect(profile.peakConcurrentEmployees).toBe(2);
        expect(profile.daily[1]).toMatchObject({
            open: "11:00", close: "17:00", peakConcurrentEmployees: 0, scheduledMinutes: 0,
        });
        expect(profile.daily[1]!.intervals.every(({ hasShortfall }) => hasShortfall)).toBe(true);
    });
});
