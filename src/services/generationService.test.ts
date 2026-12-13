import { describe, expect, it } from "vitest";
import {
    classifyGenerationFlexibility,
    findContractExtensionCandidate,
    generateShifts,
    generateShiftsForWeek,
    orderEmployeesForGeneration,
} from "./generationService";
import {
    getAdjustedMonthlyTargetMinutes,
    getAdjustedWeeklyTargetMinutes,
    getDayOfWeek,
    getShiftDurationMinutes,
    getWeekStartDate,
    timeToMinutes,
} from "./hoursService";
import type { Employee, StoreHours, VacationPeriod } from "../types/planning";
import { createInitialPlannerState } from "../state/plannerState";
import { evaluateSoftRules } from "./softRulesService";
import { getEmployeeContractualContributionMinutes } from "./breakPolicyService";

const STORE_OPEN = "10:00";
const STORE_CLOSE = "20:00";
const EIGHT_HOUR_STORE_CLOSE = "18:00";
function storeHours(open: string, close: string): StoreHours {
    return {
        days: [
            { dayOfWeek: 0, isOpen: false },
            { dayOfWeek: 1, isOpen: true, openTime: open, closeTime: close },
            { dayOfWeek: 2, isOpen: true, openTime: open, closeTime: close },
            { dayOfWeek: 3, isOpen: true, openTime: open, closeTime: close },
            { dayOfWeek: 4, isOpen: true, openTime: open, closeTime: close },
            { dayOfWeek: 5, isOpen: true, openTime: open, closeTime: close },
            { dayOfWeek: 6, isOpen: true, openTime: open, closeTime: close },
        ],
    };
}
const STORE_HOURS = storeHours(STORE_OPEN, STORE_CLOSE);
const EIGHT_HOUR_STORE_HOURS = storeHours(STORE_OPEN, EIGHT_HOUR_STORE_CLOSE);

function makeEmployee(overrides: Partial<Employee> = {}): Employee {
    return {
        id: "emp-1",
        employeeNumber: "001",
        status: "active",
        firstName: "Test",
        lastName: "Employee",
        weeklyTargetMinutes: 30 * 60,
        allowOvertime: true,
        maximumScheduledMinutesPerDay: 8 * 60,
        maxDaysPerWeek: 5,
        availability: { days: [1, 2, 3, 4, 5] },
        ...overrides,
    };
}

describe("generateShifts", () => {
    describe("public holiday contractual credits", () => {
        const weekStart = "2026-03-02";
        const holidayDate = "2026-03-04";
        const policy = createInitialPlannerState().breakPolicy;

        it("blocks weekly automation while an applicable employee remains unresolved", () => {
            const employee = makeEmployee({ weeklyTargetMinutes: 4 * 60 });
            const result = generateShiftsForWeek(
                [employee], [], STORE_HOURS, weekStart, [], undefined, [], 120, 480,
                policy, [], [{ id: "credit", employeeId: employee.id, date: holidayDate,
                    creditMinutes: null }],
            );

            expect(result.shifts).toEqual([]);
        });

        it("treats confirmed zero as resolved without reducing the shift target", () => {
            const employee = makeEmployee({ weeklyTargetMinutes: 4 * 60 });
            const result = generateShiftsForWeek(
                [employee], [], STORE_HOURS, weekStart, [], undefined, [], 120, 480,
                policy, [], [{ id: "credit", employeeId: employee.id, date: holidayDate,
                    creditMinutes: 0, confirmedAt: "2026-01-01T00:00:00Z", confirmedBy: "manager" }],
            );

            expect(getEmployeeContractualContributionMinutes(
                employee.id, result.shifts, policy,
            )).toBe(4 * 60);
        });

        it("subtracts confirmed credit and never generates contractual overtime", () => {
            const employee = makeEmployee({ weeklyTargetMinutes: 4 * 60 });
            const result = generateShiftsForWeek(
                [employee], [], STORE_HOURS, weekStart, [], undefined, [], 120, 480,
                policy, [], [{ id: "credit", employeeId: employee.id, date: holidayDate,
                    creditMinutes: 3 * 60, confirmedAt: "2026-01-01T00:00:00Z", confirmedBy: "manager" }],
            );

            expect(getEmployeeContractualContributionMinutes(
                employee.id, result.shifts, policy,
            )).toBeLessThanOrEqual(60);
        });
    });

    describe("employee daily scheduled-hours maximum", () => {
        it("counts existing scheduled time and does not add work beyond remaining daily capacity", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 40 * 60,
                maximumScheduledMinutesPerDay: 3 * 60,
                availability: { days: [1, 2, 3, 4, 5] },
            });
            const existing = [{
                id: "existing", employeeId: employee.id, date: "2026-03-02",
                start: "10:00", end: "12:00",
            }];

            const result = generateShifts(
                [employee], [], STORE_HOURS, 2026, 3, existing,
            );
            const mondayScheduled = [...existing, ...result.shifts]
                .filter(({ date }) => date === "2026-03-02")
                .reduce((total, shift) => total + getShiftDurationMinutes(shift), 0);

            expect(mondayScheduled).toBeLessThanOrEqual(employee.maximumScheduledMinutesPerDay!);
        });

        it("leaves coverage short rather than exceeding the employee maximum", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 40 * 60,
                maximumScheduledMinutesPerDay: 2 * 60,
                maxDaysPerWeek: 5,
            });
            const result = generateShifts(
                [employee], [], EIGHT_HOUR_STORE_HOURS, 2026, 3, [],
            );
            const firstMonday = result.shifts.filter(({ date }) => date === "2026-03-02");
            expect(firstMonday.reduce(
                (total, shift) => total + getShiftDurationMinutes(shift), 0,
            )).toBeLessThanOrEqual(2 * 60);
            expect(firstMonday.some(({ end }) => end === EIGHT_HOUR_STORE_CLOSE)).toBe(false);
        });

        it("does not exceed the daily maximum while fulfilling target hours", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 40 * 60,
                maximumScheduledMinutesPerDay: 3 * 60,
                maxDaysPerWeek: 6,
                availability: { days: [1, 2, 3, 4, 5, 6] },
            });
            const result = generateShifts([employee], [], STORE_HOURS, 2026, 3, []);
            const scheduledByDate = new Map<string, number>();
            for (const shift of result.shifts) {
                scheduledByDate.set(
                    shift.date,
                    (scheduledByDate.get(shift.date) ?? 0) + getShiftDurationMinutes(shift),
                );
            }
            expect([...scheduledByDate.values()].every((minutes) => minutes <= 3 * 60)).toBe(true);
        });
    });

    it("reports the weekend preference when weekly contracted hours must override it", () => {
        const configured: StoreHours = {
            days: [
                { dayOfWeek: 0, isOpen: true, openTime: "10:00", closeTime: "12:00" },
                ...([1, 2, 3, 4, 5] as const).map((dayOfWeek) => ({
                    dayOfWeek, isOpen: false as const,
                })),
                { dayOfWeek: 6, isOpen: true, openTime: "10:00", closeTime: "12:00" },
            ],
        };
        const employees = [
            makeEmployee({ id: "a", employeeNumber: "a", weeklyTargetMinutes: 4 * 60,
                availability: { days: [6, 0] } }),
            makeEmployee({ id: "b", employeeNumber: "b", weeklyTargetMinutes: 4 * 60,
                availability: { days: [6, 0] } }),
        ];
        const settings = { oneWeekendOffPerMonth: true };

        const result = generateShifts(
            employees, [], configured, 2026, 3, [], settings,
        );
        const state = createInitialPlannerState(
            result.shifts, employees, [], configured, settings,
        );
        state.selectedYear = 2026; state.selectedMonth = 3;

        expect(evaluateSoftRules(state)).toHaveLength(2);
    });

    it("uses configured operating days and per-day hours", () => {
        const configured = storeHours("10:00", "20:00");
        configured.days = configured.days.map((day) => day.dayOfWeek === 1
            ? { dayOfWeek: 1, isOpen: true, openTime: "09:00", closeTime: "18:00" }
            : day.dayOfWeek === 3
                ? { dayOfWeek: 3, isOpen: false }
                : day);
        const employee = makeEmployee({
            weeklyTargetMinutes: 60 * 60,
            maxDaysPerWeek: 6,
            availability: { days: [1, 2, 3, 4, 5, 6] },
        });

        const result = generateShifts([employee], [], configured, 2026, 3, []);

        expect(result.shifts.some(({ date }) => getDayOfWeek(date) === 3)).toBe(false);
        const monday = result.shifts.find(({ date }) => date === "2026-03-02");
        expect(monday?.start).toBe("09:00");
        expect(timeToMinutes(monday!.end)).toBeLessThanOrEqual(timeToMinutes("18:00"));
    });
    it("never generates a shift longer than eight hours", () => {
        const employee = makeEmployee({
            weeklyTargetMinutes: 60 * 60,
            maxDaysPerWeek: 6,
            availability: { days: [1, 2, 3, 4, 5, 6] },
        });

        const result = generateShifts([employee], [], STORE_HOURS, 2026, 3, []);

        expect(result.shifts.every((shift) => getShiftDurationMinutes(shift) <= 8 * 60))
            .toBe(true);
    });
    it("produces shifts for active eligible employees", () => {
        const employees = [makeEmployee()];
        const result = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        expect(result.shifts.length).toBeGreaterThan(0);
        const marchShifts = result.shifts.filter((s) => s.date.startsWith("2026-03"));
        expect(marchShifts.length).toBeGreaterThan(0);
    });

    it("does not produce shifts for inactive employees", () => {
        const employees = [makeEmployee({ status: "inactive" })];
        const result = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        expect(result.shifts).toEqual([]);
    });

    it("does not produce shifts on vacation days", () => {
        const employees = [makeEmployee()];
        const vacation: VacationPeriod = {
            id: "vac-1",
            employeeId: "emp-1",
            startDate: "2026-03-10",
            endDate: "2026-03-14",
        };
        const result = generateShifts(employees, [vacation], STORE_HOURS, 2026, 3, []);
        const vacationShifts = result.shifts.filter(
            (s) => s.employeeId === "emp-1" && s.date >= "2026-03-10" && s.date <= "2026-03-14",
        );
        expect(vacationShifts).toEqual([]);
    });

    it("does not schedule on unavailable days", () => {
        const employees = [makeEmployee({ availability: { days: [1, 2] } })];
        const result = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        const invalidDayShifts = result.shifts.filter((s) => {
            const dow = getDayOfWeek(s.date);
            return ![1, 2].includes(dow);
        });
        expect(invalidDayShifts).toEqual([]);
    });

    it("respects employee availability hours", () => {
        const employees = [makeEmployee({
            availability: {
                days: [1, 2, 3, 4, 5],
                earliestStart: "11:00",
                latestEnd: "17:00",
            },
        })];
        const result = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        for (const shift of result.shifts) {
            expect(shift.start).toBe("11:00");
            expect(timeToMinutes(shift.end)).toBeLessThanOrEqual(timeToMinutes("17:00"));
        }
    });

    it("clips availability beginning before store opening", () => {
        const employees = [makeEmployee({
            availability: {
                days: [1, 2, 3, 4, 5],
                earliestStart: "09:00",
                latestEnd: "15:00",
            },
        })];
        const result = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        for (const shift of result.shifts) {
            expect(shift.start).toBe("10:00");
            expect(timeToMinutes(shift.end)).toBeLessThanOrEqual(timeToMinutes("15:00"));
        }
    });

    it("clips availability ending after store closing", () => {
        const employees = [makeEmployee({
            availability: {
                days: [1, 2, 3, 4, 5],
                earliestStart: "16:00",
                latestEnd: "22:00",
            },
        })];
        const result = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        for (const shift of result.shifts) {
            expect(shift.start).toBe("16:00");
            expect(timeToMinutes(shift.end)).toBeLessThanOrEqual(timeToMinutes("20:00"));
        }
    });

    it("does not generate a shift when availability and store hours do not overlap", () => {
        const employees = [makeEmployee({
            availability: {
                days: [1, 2, 3, 4, 5],
                earliestStart: "21:00",
                latestEnd: "23:00",
            },
        })];
        const result = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        expect(result.shifts).toEqual([]);
    });

    it("uses day-specific hours as preferred placement when practical", () => {
        const employees = [makeEmployee({
            weeklyTargetMinutes: 6 * 60,
            maxDaysPerWeek: 2,
            availability: {
                days: [1, 2],
                earliestStart: "11:00",
                latestEnd: "17:00",
                dayHours: {
                    1: { earliestStart: "12:00", latestEnd: "16:00" },
                },
            },
        })];
        const result = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        for (const shift of result.shifts) {
            const dow = getDayOfWeek(shift.date);
            if (dow === 1) {
                expect(timeToMinutes(shift.start)).toBeGreaterThanOrEqual(timeToMinutes("12:00"));
                expect(timeToMinutes(shift.end)).toBeLessThanOrEqual(timeToMinutes("16:00"));
            } else {
                expect(shift.start).toBe("11:00");
                expect(timeToMinutes(shift.end)).toBeLessThanOrEqual(timeToMinutes("17:00"));
            }
        }
    });

    it("respects store opening hours when employee has no availability hours", () => {
        const employees = [makeEmployee()];
        const result = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        for (const shift of result.shifts) {
            expect(shift.start).toBe(STORE_OPEN);
            expect(timeToMinutes(shift.end)).toBeLessThanOrEqual(timeToMinutes(STORE_CLOSE));
        }
    });

    it("respects maximum working days per week", () => {
        const employees = [makeEmployee({ maxDaysPerWeek: 2, availability: { days: [1, 2, 3, 4, 5] } })];
        const result = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        const byWeek = new Map<string, Set<string>>();
        for (const shift of result.shifts) {
            const week = getWeekStartDate(shift.date);
            if (!byWeek.has(week)) byWeek.set(week, new Set());
            byWeek.get(week)!.add(shift.date);
        }
        for (const dates of byWeek.values()) {
            expect(dates.size).toBeLessThanOrEqual(2);
        }
    });

    it("does not violate hard constraints when targets cannot be met", () => {
        const employees = [makeEmployee({
            availability: { days: [6] },
            maxDaysPerWeek: 1,
        })];
        const result = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        for (const shift of result.shifts) {
            expect(getDayOfWeek(shift.date)).toBe(6);
        }
    });

    it("is deterministic", () => {
        const employees = [
            makeEmployee({ id: "emp-1" }),
            makeEmployee({ id: "emp-2", employeeNumber: "002" }),
        ];
        const result1 = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        const result2 = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        expect(result1.shifts).toEqual(result2.shifts);
    });

    it("uses deterministic month-scoped shift identities", () => {
        const employees = [makeEmployee()];
        const march = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        const marchAgain = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        const april = generateShifts(employees, [], STORE_HOURS, 2026, 4, []);

        expect(march.shifts.map(({ id }) => id)).toEqual(
            marchAgain.shifts.map(({ id }) => id),
        );
        expect(march.shifts[0]?.id).toBe("generated-shift-2026-03-1");
        expect(april.shifts[0]?.id).toBe("generated-shift-2026-04-1");
        expect(new Set([
            ...march.shifts.map(({ id }) => id),
            ...april.shifts.map(({ id }) => id),
        ])).toHaveLength(march.shifts.length + april.shifts.length);
    });

    it("produces canonical Shift objects", () => {
        const employees = [makeEmployee()];
        const result = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        for (const shift of result.shifts) {
            expect(shift).toHaveProperty("id");
            expect(shift).toHaveProperty("employeeId");
            expect(shift).toHaveProperty("date");
            expect(shift).toHaveProperty("start");
            expect(shift).toHaveProperty("end");
            expect(typeof shift.id).toBe("string");
            expect(typeof shift.employeeId).toBe("string");
            expect(typeof shift.date).toBe("string");
            expect(typeof shift.start).toBe("string");
            expect(typeof shift.end).toBe("string");
        }
    });

    it("leaves employee configuration unchanged", () => {
        const employee = makeEmployee();
        const original = JSON.stringify(employee);
        const employees = [employee];
        generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
        expect(JSON.stringify(employee)).toBe(original);
    });

    describe("flexibility ordering", () => {
        const hourly = makeEmployee({
            id: "hourly",
            availability: { days: [1, 2, 3, 4, 5, 6], latestEnd: "14:00" },
        });
        const daily = makeEmployee({
            id: "daily",
            availability: { days: [1, 2, 3] },
        });
        const general = makeEmployee({
            id: "general",
            availability: { days: [1, 2, 3, 4, 5, 6] },
        });

        it("classifies hour, day, and generally available employees directly", () => {
            expect(classifyGenerationFlexibility(hourly, STORE_HOURS)).toBe("hour-constrained");
            expect(classifyGenerationFlexibility(daily, STORE_HOURS)).toBe("day-constrained");
            expect(classifyGenerationFlexibility(general, STORE_HOURS)).toBe("general");
        });

        it("ranks hour-constrained, then day-constrained, then general", () => {
            expect(orderEmployeesForGeneration([general, daily, hourly], STORE_HOURS).map(({ id }) => id))
                .toEqual(["hourly", "daily", "general"]);
        });

        it("uses immutable employee identity as the deterministic tie-breaker", () => {
            const later = makeEmployee({ id: "z-employee", availability: general.availability });
            const earlier = makeEmployee({ id: "a-employee", availability: general.availability });
            expect(orderEmployeesForGeneration([later, earlier], STORE_HOURS).map(({ id }) => id))
                .toEqual(["a-employee", "z-employee"]);
        });
    });

    describe("weekly coverage allocation", () => {
        it("distributes work across every planning week", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 30 * 60,
                maxDaysPerWeek: 5,
                availability: { days: [1, 2, 3, 4, 5] },
            });

            const result = generateShifts([employee], [], STORE_HOURS, 2026, 3, []);
            const weeks = new Set(result.shifts.map(({ date }) => getWeekStartDate(date)));

            expect(weeks).toEqual(new Set([
                "2026-03-02",
                "2026-03-09",
                "2026-03-16",
                "2026-03-23",
                "2026-03-30",
            ]));
        });

        it("considers operating days through the end of the month", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 60 * 60,
                maxDaysPerWeek: 6,
                availability: { days: [1, 2, 3, 4, 5, 6] },
            });

            const result = generateShifts([employee], [], STORE_HOURS, 2026, 3, []);
            const scheduledDates = new Set(result.shifts.map(({ date }) => date));

            expect(scheduledDates.has("2026-03-02")).toBe(true);
            expect(scheduledDates.has("2026-03-31")).toBe(true);
        });

        it("covers the baseline without unnecessary stacking at opening", () => {
            const employees = [
                makeEmployee({ id: "a", employeeNumber: "a", weeklyTargetMinutes: 40 * 60 }),
                makeEmployee({ id: "b", employeeNumber: "b", weeklyTargetMinutes: 40 * 60 }),
            ];

            const result = generateShifts(employees, [], STORE_HOURS, 2026, 3, []);
            const monday = result.shifts.filter(({ date }) => date === "2026-03-02");

            expect(monday).toHaveLength(2);
            expect(monday.some(({ start }) => start !== STORE_OPEN)).toBe(true);
            expect(Math.min(...monday.map(({ start }) => timeToMinutes(start))))
                .toBe(timeToMinutes(STORE_OPEN));
            expect(Math.max(...monday.map(({ end }) => timeToMinutes(end))))
                .toBe(timeToMinutes(STORE_CLOSE));
        });

        it("uses a constrained employee where they can contribute and flexibility later", () => {
            const constrained = makeEmployee({
                id: "constrained",
                employeeNumber: "c",
                weeklyTargetMinutes: 25 * 60,
                availability: { days: [1, 2, 3, 4, 5], earliestStart: "10:00", latestEnd: "15:00" },
            });
            const flexible = makeEmployee({
                id: "flexible",
                employeeNumber: "f",
                weeklyTargetMinutes: 30 * 60,
            });

            const result = generateShifts([flexible, constrained], [], STORE_HOURS, 2026, 3, []);
            const monday = result.shifts.filter(({ date }) => date === "2026-03-02");
            const constrainedShift = monday.find(({ employeeId }) => employeeId === constrained.id);
            const flexibleShift = monday.find(({ employeeId }) => employeeId === flexible.id);

            expect(constrainedShift).toBeDefined();
            expect(constrainedShift?.end).toBe("15:00");
            expect(flexibleShift).toBeDefined();
            expect(flexibleShift?.end).toBe(STORE_CLOSE);
        });

        it("uses authoritative adjusted weekly targets without massively overscheduling", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 20 * 60,
                maxDaysPerWeek: 5,
                availability: { days: [1, 2, 3, 4, 5] },
            });
            const vacations: VacationPeriod[] = [{
                id: "vacation",
                employeeId: employee.id,
                startDate: "2026-03-09",
                endDate: "2026-03-10",
            }];

            const result = generateShifts([employee], vacations, STORE_HOURS, 2026, 3, []);
            for (const weekStart of new Set(result.shifts.map(({ date }) => getWeekStartDate(date)))) {
                const weekEndDate = new Date(`${weekStart}T00:00:00.000Z`);
                weekEndDate.setUTCDate(weekEndDate.getUTCDate() + 5);
                const weekEnd = weekEndDate.toISOString().slice(0, 10);
                const paid = result.shifts
                    .filter(({ date }) => getWeekStartDate(date) === weekStart)
                    .reduce((sum, shift) => sum + getShiftDurationMinutes(shift), 0);
                expect(paid).toBeLessThanOrEqual(
                    getAdjustedWeeklyTargetMinutes(employee, vacations, weekStart, weekEnd),
                );
            }
        });

        it("leaves impossible coverage unresolved instead of violating availability", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 20 * 60,
                maxDaysPerWeek: 5,
                availability: {
                    days: [1, 2, 3, 4, 5],
                    earliestStart: "10:00",
                    latestEnd: "12:00",
                },
            });

            const result = generateShifts([employee], [], STORE_HOURS, 2026, 3, []);

            expect(result.shifts.length).toBeGreaterThan(0);
            expect(result.shifts.every(({ start, end }) => start === "10:00" && end === "12:00"))
                .toBe(true);
        });

        it("uses deterministic 30-minute boundaries and avoids tiny target-closing shifts", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 140,
                maxDaysPerWeek: 5,
                availability: { days: [1, 2, 3, 4, 5], earliestStart: "10:00", latestEnd: "15:00" },
            });

            const result = generateShifts([employee], [], STORE_HOURS, 2026, 3, []);

            expect(result.shifts.every((shift) =>
                timeToMinutes(shift.start) % 30 === 0 &&
                timeToMinutes(shift.end) % 30 === 0 &&
                getShiftDurationMinutes(shift) >= 120,
            )).toBe(true);
        });

        it("uses the configured full scheduled-duration minimum", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 4 * 60,
                maxDaysPerWeek: 5,
                availability: { days: [1, 2, 3, 4, 5], earliestStart: "10:00", latestEnd: "18:00" },
            });

            const result = generateShifts(
                [employee], [], STORE_HOURS, 2026, 3, [], undefined, [], 4 * 60,
            );

            expect(result.shifts.length).toBeGreaterThan(0);
            expect(result.shifts.every((shift) => getShiftDurationMinutes(shift) >= 4 * 60))
                .toBe(true);
        });

        it("leaves a sub-minimum remaining target or contiguous window unscheduled", () => {
            const belowTarget = makeEmployee({
                weeklyTargetMinutes: 3 * 60,
                availability: { days: [1, 2, 3, 4, 5], earliestStart: "10:00", latestEnd: "18:00" },
            });
            const shortWindow = makeEmployee({
                id: "short-window",
                weeklyTargetMinutes: 8 * 60,
                availability: { days: [1, 2, 3, 4, 5], earliestStart: "10:00", latestEnd: "13:00" },
            });

            expect(generateShifts(
                [belowTarget], [], STORE_HOURS, 2026, 3, [], undefined, [], 4 * 60,
            ).shifts).toEqual([]);
            expect(generateShifts(
                [shortWindow], [], STORE_HOURS, 2026, 3, [], undefined, [], 4 * 60,
            ).shifts).toEqual([]);
        });

        it.each(["2026-11-30", "2026-12-28"])(
            "applies the same minimum across the boundary week starting %s",
            (weekStart) => {
                const employee = makeEmployee({
                    weeklyTargetMinutes: 8 * 60,
                    maxDaysPerWeek: 5,
                    availability: { days: [1, 2, 3, 4, 5, 6], earliestStart: "10:00", latestEnd: "18:00" },
                });
                const result = generateShiftsForWeek(
                    [employee], [], STORE_HOURS, weekStart, [], undefined, [], 4 * 60,
                );

                expect(result.shifts.length).toBeGreaterThan(0);
                expect(result.shifts.every((shift) => getShiftDurationMinutes(shift) >= 4 * 60))
                    .toBe(true);
            },
        );
    });

    describe("generated weekly target ceiling", () => {
        it("leaves coverage unresolved rather than exceeding the adjusted weekly target", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 6 * 60,
                maxDaysPerWeek: 1,
                availability: { days: [1] },
            });

            const result = generateShifts([employee], [], EIGHT_HOUR_STORE_HOURS, 2026, 3, []);
            const firstMonday = result.shifts.find(({ date }) => date === "2026-03-02");

            expect(firstMonday).toBeDefined();
            expect(getShiftDurationMinutes(firstMonday!)).toBeLessThanOrEqual(
                employee.weeklyTargetMinutes,
            );
            expect(firstMonday?.end).not.toBe(EIGHT_HOUR_STORE_CLOSE);
        });

        it("may complete coverage when doing so stays within the weekly target", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 7 * 60,
                maxDaysPerWeek: 1,
                availability: { days: [1] },
            });

            const result = generateShifts([employee], [], EIGHT_HOUR_STORE_HOURS, 2026, 3, []);
            const shift = result.shifts.find(({ date }) => date === "2026-03-02");

            expect(shift).toMatchObject({ start: "10:00", end: "17:00" });
            expect(getShiftDurationMinutes(shift!)).toBe(employee.weeklyTargetMinutes);
        });

        it("does not use target overage to close a substantial coverage gap", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 4 * 60,
                maxDaysPerWeek: 1,
                availability: { days: [1] },
            });

            const result = generateShifts([employee], [], EIGHT_HOUR_STORE_HOURS, 2026, 3, []);
            const shift = result.shifts.find(({ date }) => date === "2026-03-02");

            expect(shift?.end).not.toBe(EIGHT_HOUR_STORE_CLOSE);
            expect(getShiftDurationMinutes(shift!)).toBeLessThanOrEqual(employee.weeklyTargetMinutes);
        });

        it("never extends beyond legal availability", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 6 * 60,
                maxDaysPerWeek: 1,
                availability: { days: [1], earliestStart: "10:00", latestEnd: "19:00" },
            });

            const result = generateShifts([employee], [], EIGHT_HOUR_STORE_HOURS, 2026, 3, []);

            expect(result.shifts.every(({ end }) => timeToMinutes(end) <= timeToMinutes("19:00")))
                .toBe(true);
        });

        it("does not exceed the vacation-adjusted monthly target across partial weeks", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 20 * 60,
                maxDaysPerWeek: 5,
                availability: { days: [1, 2, 3, 4, 5] },
            });
            const vacations: VacationPeriod[] = [{
                id: "vacation",
                employeeId: employee.id,
                startDate: "2026-03-09",
                endDate: "2026-03-13",
            }];

            const result = generateShifts(
                [employee], vacations, STORE_HOURS, 2026, 3, [],
            );
            const generatedPaid = result.shifts.reduce(
                (total, shift) => total + getShiftDurationMinutes(shift), 0,
            );

            expect(generatedPaid).toBeLessThanOrEqual(
                getAdjustedMonthlyTargetMinutes(employee, vacations, 2026, 3),
            );
        });
    });

    describe("preferred hours", () => {
        it("places generated work inside day-specific preferred hours when practical", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 330,
                maxDaysPerWeek: 1,
                availability: {
                    days: [1],
                    earliestStart: "10:00",
                    latestEnd: "20:00",
                    dayHours: { 1: { earliestStart: "12:00", latestEnd: "18:00" } },
                },
            });

            const result = generateShifts([employee], [], STORE_HOURS, 2026, 3, []);
            const shift = result.shifts.find(({ date }) => date === "2026-03-02");

            expect(shift).toMatchObject({ start: "12:00", end: "17:30" });
        });

        it("clips preferred placement to legal availability", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 330,
                maxDaysPerWeek: 1,
                availability: {
                    days: [1],
                    earliestStart: "10:00",
                    latestEnd: "17:00",
                    dayHours: { 1: { earliestStart: "12:00", latestEnd: "18:00" } },
                },
            });

            const result = generateShifts([employee], [], STORE_HOURS, 2026, 3, []);

            expect(result.shifts.every(({ end }) => timeToMinutes(end) <= timeToMinutes("17:00")))
                .toBe(true);
        });

        it("may leave preferred hours to satisfy baseline coverage", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 8 * 60,
                maxDaysPerWeek: 1,
                availability: {
                    days: [1],
                    earliestStart: "10:00",
                    latestEnd: "20:00",
                    dayHours: { 1: { earliestStart: "12:00", latestEnd: "18:00" } },
                },
            });

            const result = generateShifts([employee], [], STORE_HOURS, 2026, 3, []);
            const shift = result.shifts.find(({ date }) => date === "2026-03-02");

            expect(shift).toMatchObject({ start: "10:00", end: "18:00" });
        });

        it("remains deterministic with preferred-hour placement", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 330,
                maxDaysPerWeek: 1,
                availability: {
                    days: [1],
                    dayHours: { 1: { earliestStart: "12:00", latestEnd: "18:00" } },
                },
            });

            expect(generateShifts([employee], [], STORE_HOURS, 2026, 3, []))
                .toEqual(generateShifts([employee], [], STORE_HOURS, 2026, 3, []));
        });
    });

    describe("cross-month weekly boundaries", () => {
        const boundaryEmployee = makeEmployee({
            weeklyTargetMinutes: 40 * 60,
            maxDaysPerWeek: 5,
            availability: { days: [1, 2, 3, 4, 5, 6] },
        });

        it("counts next-month shifts when generating the previous month", () => {
            const existing = [
                { id: "oct-1", employeeId: boundaryEmployee.id, date: "2026-10-01", start: "10:00", end: "18:00" },
                { id: "oct-2", employeeId: boundaryEmployee.id, date: "2026-10-02", start: "10:00", end: "18:00" },
                { id: "oct-3", employeeId: boundaryEmployee.id, date: "2026-10-03", start: "10:00", end: "18:00" },
            ];
            const original = JSON.stringify(existing);

            const result = generateShifts(
                [boundaryEmployee], [], STORE_HOURS, 2026, 9, existing,
            );
            const boundaryWeek = result.shifts.filter(
                ({ date }) => getWeekStartDate(date) === "2026-09-28",
            );

            expect(boundaryWeek).toHaveLength(2);
            expect(result.shifts.every(({ date }) => date.startsWith("2026-09-"))).toBe(true);
            expect(JSON.stringify(existing)).toBe(original);
        });

        it("counts previous-month shifts when generating the following month", () => {
            const existing = [
                { id: "sep-28", employeeId: boundaryEmployee.id, date: "2026-09-28", start: "10:00", end: "18:00" },
                { id: "sep-29", employeeId: boundaryEmployee.id, date: "2026-09-29", start: "10:00", end: "18:00" },
                { id: "sep-30", employeeId: boundaryEmployee.id, date: "2026-09-30", start: "10:00", end: "18:00" },
            ];

            const result = generateShifts(
                [boundaryEmployee], [], STORE_HOURS, 2026, 10, existing,
            );
            const boundaryWeek = result.shifts.filter(
                ({ date }) => getWeekStartDate(date) === "2026-09-28",
            );

            expect(boundaryWeek).toHaveLength(2);
            expect(result.shifts.every(({ date }) => date.startsWith("2026-10-"))).toBe(true);
        });

        it("includes outside-month paid time in weekly target accounting", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 14 * 60,
                maxDaysPerWeek: 5,
                availability: { days: [1, 2, 3, 4, 5, 6] },
            });
            const existing = [
                { id: "sep-28", employeeId: employee.id, date: "2026-09-28", start: "10:00", end: "18:00" },
                { id: "sep-29", employeeId: employee.id, date: "2026-09-29", start: "10:00", end: "18:00" },
            ];

            const result = generateShifts([employee], [], STORE_HOURS, 2026, 10, existing);

            expect(result.shifts.some(
                ({ date }) => date >= "2026-10-01" && date <= "2026-10-03",
            )).toBe(false);
        });
    });

    describe("post-coverage contract fulfillment", () => {
        it("extends an existing generated shift when the remaining target is below the creation minimum", () => {
            const configured = storeHours("10:00", "16:00");
            const constrained = makeEmployee({
                id: "opening",
                employeeNumber: "opening",
                weeklyTargetMinutes: 2 * 60,
                maxDaysPerWeek: 1,
                availability: { days: [1], earliestStart: "10:00", latestEnd: "12:00" },
            });
            const employee = makeEmployee({
                id: "extend",
                employeeNumber: "extend",
                weeklyTargetMinutes: 5 * 60 + 30,
                maxDaysPerWeek: 1,
                availability: { days: [1], earliestStart: "10:00", latestEnd: "16:00" },
            });

            const result = generateShiftsForWeek(
                [constrained, employee], [], configured, "2026-03-02", [], undefined, [], 4 * 60,
            );
            const extended = result.shifts.find(({ employeeId }) => employeeId === employee.id);

            expect(extended).toMatchObject({ start: "10:00", end: "15:30" });
            expect(getShiftDurationMinutes(extended!)).toBe(5 * 60 + 30);
            expect(getShiftDurationMinutes(extended!)).toBe(employee.weeklyTargetMinutes);
        });

        it("uses full scheduled duration without inferred-break target overage", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 5 * 60 + 30,
                allowOvertime: false,
                maxDaysPerWeek: 1,
                availability: { days: [1], earliestStart: "10:00", latestEnd: "16:00" },
            });
            const result = generateShiftsForWeek(
                [employee], [], storeHours("10:00", "16:00"), "2026-03-02", [], undefined, [], 4 * 60,
            );
            const generated = result.shifts[0]!;

            expect(getShiftDurationMinutes(generated)).toBe(employee.weeklyTargetMinutes);
        });

        it("extends an existing shift for a 30-minute remaining target", () => {
            const employee = makeEmployee();
            const shift = {
                id: "generated",
                employeeId: employee.id,
                date: "2026-03-02",
                start: "10:00",
                end: "13:00",
            };

            const candidate = findContractExtensionCandidate(
                employee, STORE_HOURS, shift, 30,
            );

            expect(candidate).not.toBeNull();
            expect(getShiftDurationMinutes(candidate!) - getShiftDurationMinutes(shift)).toBe(30);
        });

        it("extends an existing shift for a 60-minute remaining target", () => {
            const employee = makeEmployee();
            const shift = {
                id: "generated",
                employeeId: employee.id,
                date: "2026-03-02",
                start: "10:00",
                end: "13:00",
            };

            const candidate = findContractExtensionCandidate(
                employee, STORE_HOURS, shift, 60,
            );

            expect(candidate).not.toBeNull();
            expect(getShiftDurationMinutes(candidate!) - getShiftDurationMinutes(shift)).toBe(60);
        });

        it("does not extend by less than the 30-minute scheduling increment", () => {
            const employee = makeEmployee();
            const shift = {
                id: "generated",
                employeeId: employee.id,
                date: "2026-03-02",
                start: "10:00",
                end: "14:30",
            };

            const candidate = findContractExtensionCandidate(
                employee, STORE_HOURS, shift, 15,
            );

            expect(candidate).toBeNull();
        });

        it("does not extend past the remaining target, legal window, or eight-hour limit", () => {
            const employee = makeEmployee({
                availability: {
                    days: [1, 2, 3, 4, 5],
                    earliestStart: "10:00",
                    latestEnd: "18:00",
                },
            });
            const shift = {
                id: "generated",
                employeeId: employee.id,
                date: "2026-03-02",
                start: "10:00",
                end: "17:30",
            };

            const candidate = findContractExtensionCandidate(
                employee, STORE_HOURS, shift, 30,
            );

            expect(candidate).toMatchObject({ start: "10:00", end: "18:00" });
            expect(getShiftDurationMinutes(candidate!)).toBe(8 * 60);
            expect(getShiftDurationMinutes(candidate!) - getShiftDurationMinutes(shift)).toBeLessThanOrEqual(30);
            expect(findContractExtensionCandidate(employee, STORE_HOURS, candidate!, 30)).toBeNull();
        });

        it("continues allocating meaningful work after baseline coverage is complete", () => {
            const coverageEmployee = makeEmployee({
                id: "coverage",
                employeeNumber: "coverage",
                weeklyTargetMinutes: 35 * 60,
            });
            const underTarget = makeEmployee({
                id: "under-target",
                employeeNumber: "under-target",
                weeklyTargetMinutes: 14 * 60,
            });

            const result = generateShifts(
                [coverageEmployee, underTarget], [], STORE_HOURS, 2026, 3, [],
            );
            const underTargetShifts = result.shifts.filter(
                ({ employeeId }) => employeeId === underTarget.id,
            );

            expect(underTargetShifts.length).toBeGreaterThan(0);
            expect(underTargetShifts.some((shift) =>
                result.shifts.some((other) => other.id !== shift.id && other.date === shift.date),
            )).toBe(true);
        });

        it("does not create tiny shifts merely to eliminate a small target remainder", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 90,
                maxDaysPerWeek: 5,
                availability: { days: [1, 2, 3, 4, 5] },
            });

            const result = generateShifts([employee], [], STORE_HOURS, 2026, 3, []);

            expect(result.shifts).toEqual([]);
        });

        it("leaves an unavoidable deficit rather than violating maximum days or shift duration", () => {
            const employee = makeEmployee({
                weeklyTargetMinutes: 40 * 60,
                maxDaysPerWeek: 1,
                availability: { days: [1, 2, 3, 4, 5] },
            });

            const result = generateShifts([employee], [], STORE_HOURS, 2026, 3, []);
            const week = result.shifts.filter(({ date }) => getWeekStartDate(date) === "2026-03-02");

            expect(new Set(week.map(({ date }) => date))).toHaveLength(1);
            expect(week.every((shift) => getShiftDurationMinutes(shift) <= 8 * 60)).toBe(true);
            expect(week.reduce((total, shift) => total + getShiftDurationMinutes(shift), 0))
                .toBeLessThan(employee.weeklyTargetMinutes);
        });
    });

    describe("flexibility-preserving placement", () => {
        it("uses an earlier-ending employee for early coverage and preserves flexibility for closing", () => {
            const early = makeEmployee({
                id: "early",
                employeeNumber: "early",
                weeklyTargetMinutes: 25 * 60,
                availability: { days: [1, 2, 3, 4, 5], earliestStart: "10:00", latestEnd: "17:00" },
            });
            const flexible = makeEmployee({
                id: "flexible",
                employeeNumber: "flexible",
                weeklyTargetMinutes: 25 * 60,
                availability: { days: [1, 2, 3, 4, 5], earliestStart: "10:00", latestEnd: "20:00" },
            });

            const result = generateShifts([flexible, early], [], STORE_HOURS, 2026, 3, []);
            const monday = result.shifts.filter(({ date }) => date === "2026-03-02");
            const earlyShift = monday.find(({ employeeId }) => employeeId === early.id);
            const flexibleShift = monday.find(({ employeeId }) => employeeId === flexible.id);

            expect(earlyShift?.start).toBe(STORE_OPEN);
            expect(timeToMinutes(earlyShift!.end)).toBeLessThanOrEqual(timeToMinutes("17:00"));
            expect(flexibleShift?.end).toBe(STORE_CLOSE);
        });

        it("uses a later-starting employee for suitable later coverage", () => {
            const flexible = makeEmployee({
                id: "flexible",
                employeeNumber: "flexible",
                weeklyTargetMinutes: 20 * 60,
            });
            const late = makeEmployee({
                id: "late",
                employeeNumber: "late",
                weeklyTargetMinutes: 20 * 60,
                availability: { days: [1, 2, 3, 4, 5], earliestStart: "12:00", latestEnd: "20:00" },
            });

            const result = generateShifts([late, flexible], [], STORE_HOURS, 2026, 3, []);
            const lateShift = result.shifts.find(
                ({ employeeId, date }) => employeeId === late.id && date === "2026-03-02",
            );

            expect(timeToMinutes(lateShift!.start)).toBeGreaterThan(timeToMinutes(STORE_OPEN));
            expect(lateShift?.end).toBe(STORE_CLOSE);
        });
    });

    it("generates scheduled duration needed for the target contribution without contractual overtime", () => {
        const state = createInitialPlannerState();
        const employee = {
            ...state.employees[0]!, weeklyTargetMinutes: 7 * 60, maxDaysPerWeek: 1,
            maximumScheduledMinutesPerDay: 8 * 60,
            availability: { days: [1], earliestStart: "10:00", latestEnd: "18:00" },
        };
        const storeHours: StoreHours = {
            days: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => dayOfWeek === 1
                ? { dayOfWeek: 1 as const, isOpen: true as const, openTime: "10:00", closeTime: "18:00" }
                : { dayOfWeek: dayOfWeek as 0 | 2 | 3 | 4 | 5 | 6, isOpen: false as const }),
        };
        const breakPolicy = {
            contractualContributionMode: "exclude-breaks" as const,
            rules: [{ minimumShiftMinutes: 480, breakMinutes: 60 }],
        };

        const result = generateShiftsForWeek(
            [employee], [], storeHours, "2026-03-02", [], state.softRules, [],
            state.minimumScheduledMinutesPerDay, state.maximumScheduledMinutesPerDay, breakPolicy,
        );

        expect(result.shifts).toHaveLength(1);
        expect(getShiftDurationMinutes(result.shifts[0]!)).toBe(8 * 60);
        expect(getEmployeeContractualContributionMinutes(
            employee.id, result.shifts, breakPolicy,
        )).toBe(7 * 60);
    });

    it("allows a longer scheduled shift when a break threshold lowers contribution to the deficit", () => {
        const state = createInitialPlannerState();
        const employee = {
            ...state.employees[0]!, weeklyTargetMinutes: 3 * 60, maxDaysPerWeek: 1,
            maximumScheduledMinutesPerDay: 8 * 60,
            availability: { days: [1], earliestStart: "10:00", latestEnd: "15:00" },
        };
        const storeHours: StoreHours = {
            days: [
                { dayOfWeek: 0, isOpen: false },
                { dayOfWeek: 1, isOpen: true, openTime: "10:00", closeTime: "15:00" },
                { dayOfWeek: 2, isOpen: false }, { dayOfWeek: 3, isOpen: false },
                { dayOfWeek: 4, isOpen: false }, { dayOfWeek: 5, isOpen: false },
                { dayOfWeek: 6, isOpen: false },
            ],
        };
        const breakPolicy = {
            contractualContributionMode: "exclude-breaks" as const,
            rules: [{ minimumShiftMinutes: 300, breakMinutes: 120 }],
        };

        const result = generateShiftsForWeek(
            [employee], [], storeHours, "2026-03-02", [], state.softRules, [],
            4 * 60 + 30, 8 * 60, breakPolicy,
        );

        expect(result.shifts).toHaveLength(1);
        expect(getShiftDurationMinutes(result.shifts[0]!)).toBe(5 * 60);
        expect(getEmployeeContractualContributionMinutes(
            employee.id, result.shifts, breakPolicy,
        )).toBe(3 * 60);
    });

    it("enforces extension scheduled capacity separately from contractual deficit", () => {
        const employee = makeEmployee({
            weeklyTargetMinutes: 5 * 60,
            availability: { days: [1], earliestStart: "10:00", latestEnd: "18:00" },
        });
        const shift = {
            id: "existing", employeeId: employee.id, date: "2026-03-02",
            start: "10:00", end: "14:30",
        };
        const breakPolicy = {
            contractualContributionMode: "exclude-breaks" as const,
            rules: [{ minimumShiftMinutes: 300, breakMinutes: 120 }],
        };

        const candidate = findContractExtensionCandidate(
            employee, STORE_HOURS, shift, 60, 8 * 60, breakPolicy, 60,
        );

        expect(candidate).toBeNull();
    });

    describe("target-fulfillment outcomes", () => {
        it("allows a protected weekend to yield to contractual fulfillment", () => {
            const configured: StoreHours = {
                days: [
                    { dayOfWeek: 0, isOpen: false }, { dayOfWeek: 1, isOpen: false },
                    { dayOfWeek: 2, isOpen: false }, { dayOfWeek: 3, isOpen: false },
                    { dayOfWeek: 4, isOpen: false }, { dayOfWeek: 5, isOpen: false },
                    { dayOfWeek: 6, isOpen: true, openTime: "10:00", closeTime: "12:00" },
                ],
            };
            const protectedEmployee = makeEmployee({
                id: "a-protected", employeeNumber: "a", weeklyTargetMinutes: 2 * 60,
                maxDaysPerWeek: 1, availability: { days: [6] },
            });
            const coverageEmployee = makeEmployee({
                id: "b-coverage", employeeNumber: "b", weeklyTargetMinutes: 10 * 60,
                maxDaysPerWeek: 5, availability: { days: [6] },
            });

            const result = generateShifts(
                [protectedEmployee, coverageEmployee], [], configured, 2026, 3, [],
                { oneWeekendOffPerMonth: true },
            );

            expect(result.shifts).toContainEqual(expect.objectContaining({
                employeeId: protectedEmployee.id, date: "2026-03-07",
            }));
        });

        it("places residual target work on the least-loaded eligible date", () => {
            const configured = storeHours("10:00", "12:00");
            configured.days = configured.days.map((day) =>
                day.dayOfWeek === 1 || day.dayOfWeek === 2
                    ? day
                    : { dayOfWeek: day.dayOfWeek, isOpen: false as const });
            const employee = makeEmployee({
                id: "target", employeeNumber: "target", weeklyTargetMinutes: 2 * 60,
                maxDaysPerWeek: 1, availability: { days: [1, 2] },
            });
            const existing = [
                { id: "mon-1", employeeId: "cover-1", date: "2026-03-02", start: "10:00", end: "12:00" },
                { id: "mon-2", employeeId: "cover-2", date: "2026-03-02", start: "10:00", end: "12:00" },
                { id: "tue-1", employeeId: "cover-1", date: "2026-03-03", start: "10:00", end: "12:00" },
            ];

            const result = generateShiftsForWeek(
                [employee], [], configured, "2026-03-02", existing,
            );

            expect(result.shifts).toEqual([
                expect.objectContaining({ employeeId: employee.id, date: "2026-03-03" }),
            ]);
        });

        it("continues to a feasible ranked date when the first date cannot form a shift", () => {
            const configured: StoreHours = {
                days: [
                    { dayOfWeek: 0, isOpen: false },
                    { dayOfWeek: 1, isOpen: true, openTime: "10:00", closeTime: "11:00" },
                    { dayOfWeek: 2, isOpen: true, openTime: "10:00", closeTime: "12:00" },
                    { dayOfWeek: 3, isOpen: false }, { dayOfWeek: 4, isOpen: false },
                    { dayOfWeek: 5, isOpen: false }, { dayOfWeek: 6, isOpen: false },
                ],
            };
            const employee = makeEmployee({
                weeklyTargetMinutes: 2 * 60, maxDaysPerWeek: 1, availability: { days: [1, 2] },
            });
            const existing = [
                { id: "cover-mon", employeeId: "cover", date: "2026-03-02", start: "10:00", end: "11:00" },
                { id: "cover-tue", employeeId: "cover", date: "2026-03-03", start: "10:00", end: "12:00" },
            ];

            const result = generateShiftsForWeek(
                [employee], [], configured, "2026-03-02", existing,
            );

            expect(result.shifts).toEqual([
                expect.objectContaining({ employeeId: employee.id, date: "2026-03-03" }),
            ]);
        });

        it("excludes infeasible dates when sizing the shift on a feasible ranked date", () => {
            const configured: StoreHours = {
                days: [
                    { dayOfWeek: 0, isOpen: false },
                    { dayOfWeek: 1, isOpen: true, openTime: "10:00", closeTime: "11:00" },
                    { dayOfWeek: 2, isOpen: true, openTime: "10:00", closeTime: "16:00" },
                    { dayOfWeek: 3, isOpen: false }, { dayOfWeek: 4, isOpen: false },
                    { dayOfWeek: 5, isOpen: false }, { dayOfWeek: 6, isOpen: false },
                ],
            };
            const employee = makeEmployee({
                weeklyTargetMinutes: 6 * 60, maxDaysPerWeek: 2, availability: { days: [1, 2] },
            });
            const existing = [
                { id: "cover-mon", employeeId: "cover", date: "2026-03-02", start: "10:00", end: "11:00" },
                { id: "cover-tue", employeeId: "cover", date: "2026-03-03", start: "10:00", end: "16:00" },
            ];

            const result = generateShiftsForWeek(
                [employee], [], configured, "2026-03-02", existing,
            );

            expect(result.shifts).toEqual([expect.objectContaining({
                employeeId: employee.id,
                date: "2026-03-03",
                start: "10:00",
                end: "16:00",
            })]);
        });

        it("uses a feasible protected date when the ranked non-protected date is infeasible", () => {
            const configured: StoreHours = {
                days: [
                    { dayOfWeek: 0, isOpen: false },
                    { dayOfWeek: 1, isOpen: true, openTime: "10:00", closeTime: "11:00" },
                    { dayOfWeek: 2, isOpen: false }, { dayOfWeek: 3, isOpen: false },
                    { dayOfWeek: 4, isOpen: false }, { dayOfWeek: 5, isOpen: false },
                    { dayOfWeek: 6, isOpen: true, openTime: "10:00", closeTime: "12:00" },
                ],
            };
            const employee = makeEmployee({
                weeklyTargetMinutes: 2 * 60, maxDaysPerWeek: 1, availability: { days: [1, 6] },
            });
            const existing = [
                { id: "cover-mon", employeeId: "cover", date: "2026-03-02", start: "10:00", end: "11:00" },
                { id: "cover-sat", employeeId: "cover", date: "2026-03-07", start: "10:00", end: "12:00" },
            ];

            const result = generateShiftsForWeek(
                [employee], [], configured, "2026-03-02", existing,
                { oneWeekendOffPerMonth: true },
            );

            expect(result.shifts).toEqual([
                expect.objectContaining({ employeeId: employee.id, date: "2026-03-07" }),
            ]);
        });

        it.each([
            ["include-breaks", 10 * 60, 5 * 60],
            ["exclude-breaks", 9 * 60 + 30, 4 * 60 + 45],
        ] as const)(
            "preserves a partially planned week in %s mode",
            (contractualContributionMode, targetMinutes, expectedContribution) => {
                const configured = storeHours("10:00", "15:00");
                configured.days = configured.days.map((day) =>
                    day.dayOfWeek === 1 || day.dayOfWeek === 2
                        ? day
                        : { dayOfWeek: day.dayOfWeek, isOpen: false as const });
                const employee = makeEmployee({
                    weeklyTargetMinutes: targetMinutes, maxDaysPerWeek: 2,
                    availability: { days: [1, 2] },
                });
                const existing = [{
                    id: "manual", employeeId: employee.id, date: "2026-03-02",
                    start: "10:00", end: "15:00",
                }];
                const original = JSON.stringify(existing);
                const breakPolicy = {
                    contractualContributionMode,
                    rules: [{ minimumShiftMinutes: 300, breakMinutes: 15 }],
                };

                const result = generateShiftsForWeek(
                    [employee], [], configured, "2026-03-02", existing,
                    undefined, [], 2 * 60, 8 * 60, breakPolicy,
                );

                expect(JSON.stringify(existing)).toBe(original);
                expect(result.shifts).toEqual([
                    expect.objectContaining({ employeeId: employee.id, date: "2026-03-03" }),
                ]);
                expect(getEmployeeContractualContributionMinutes(
                    employee.id, result.shifts, breakPolicy,
                )).toBe(expectedContribution);
            },
        );

        it("documents the greedy future-day scarcity limitation without backtracking", () => {
            const configured = storeHours("10:00", "14:00");
            configured.days = configured.days.map((day) =>
                day.dayOfWeek === 1 || day.dayOfWeek === 2
                    ? day
                    : { dayOfWeek: day.dayOfWeek, isOpen: false as const });
            const early = makeEmployee({
                id: "early", employeeNumber: "early", weeklyTargetMinutes: 2 * 60,
                maxDaysPerWeek: 1,
                availability: { days: [1, 2], earliestStart: "10:00", latestEnd: "12:00" },
            });
            const late = makeEmployee({
                id: "late", employeeNumber: "late", weeklyTargetMinutes: 2 * 60,
                maxDaysPerWeek: 1,
                availability: { days: [1, 2], earliestStart: "12:00", latestEnd: "14:00" },
            });
            const mondayOnly = makeEmployee({
                id: "monday", employeeNumber: "monday", weeklyTargetMinutes: 4 * 60,
                maxDaysPerWeek: 1, availability: { days: [1] },
            });

            const result = generateShiftsForWeek(
                [mondayOnly, early, late], [], configured, "2026-03-02", [],
            );

            expect(result.shifts.filter(({ date }) => date === "2026-03-02")).toHaveLength(3);
            expect(result.shifts.filter(({ date }) => date === "2026-03-03")).toEqual([]);
        });
    });
});
