import { describe, expect, it } from "vitest";
import { createInitialPlannerState } from "../state/plannerState";
import { validatePlannerState, validateShift, validateShiftChange } from "./validationService";
import { cloneStoreHours, DEFAULT_STORE_HOURS } from "./storeHoursService";

describe("vacation shift validation", () => {
    it("blocks a shift during the employee's vacation, including its boundary days", () => {
        const state = createInitialPlannerState();
        state.vacations = [{
            id: "vacation-1",
            employeeId: "a",
            startDate: "2026-09-07",
            endDate: "2026-09-09",
        }];

        for (const date of ["2026-09-07", "2026-09-08", "2026-09-09"]) {
            const issues = validateShift(state, {
                id: `shift-${date}`,
                employeeId: "a",
                date,
                start: "10:30",
                end: "15:30",
            });
            expect(issues).toContainEqual(expect.objectContaining({
                severity: "error",
                category: "availability",
                employeeId: "a",
                date,
                message: expect.stringContaining("on vacation"),
            }));
        }
    });

    it("does not block another employee or a date outside the vacation", () => {
        const state = createInitialPlannerState();
        state.vacations = [{
            id: "vacation-1",
            employeeId: "a",
            startDate: "2026-09-07",
            endDate: "2026-09-09",
        }];

        expect(validateShift(state, {
            id: "other-employee", employeeId: "b", date: "2026-09-08", start: "10:30", end: "15:30",
        }).some((issue) => issue.message.includes("on vacation"))).toBe(false);
        expect(validateShift(state, {
            id: "after-vacation", employeeId: "a", date: "2026-09-10", start: "10:30", end: "15:30",
        }).some((issue) => issue.message.includes("on vacation"))).toBe(false);
    });

    it("reports an existing conflicting shift in planner validation", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 9;
        state.vacations = [{
            id: "vacation-1", employeeId: "a", startDate: "2026-09-07", endDate: "2026-09-09",
        }];
        state.shifts = [{
            id: "shift-1", employeeId: "a", date: "2026-09-08", start: "10:30", end: "15:30",
        }];

        expect(validatePlannerState(state)).toContainEqual(expect.objectContaining({
            severity: "error",
            employeeId: "a",
            date: "2026-09-08",
            message: expect.stringContaining("on vacation"),
        }));
    });
});

describe("sickness shift validation", () => {
    it("keeps an existing shift and reports a hard sickness conflict", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 10;
        const employee = state.employees[0];
        state.shifts = [{ id: "sick-shift", employeeId: employee.id, date: "2026-10-05", start: "10:00", end: "14:00" }];
        state.sicknesses = [{ id: "sick-1", employeeId: employee.id, startDate: "2026-10-05", endDate: "2026-10-05" }];
        const issues = validatePlannerState(state);
        expect(state.shifts).toHaveLength(1);
        expect(issues.some((issue) => issue.severity === "error" && issue.message.includes("reported sick"))).toBe(true);
    });
});

describe("contractual contribution validation", () => {
    it("includes confirmed holiday credit in overtime and suppresses unresolved accounting", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 9;
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 4 * 60, allowOvertime: false,
        }];
        state.shifts = [{
            id: "shift", employeeId: "a", date: "2026-09-07", start: "10:30", end: "13:30",
        }];
        state.publicHolidayCredits = [{
            id: "credit", employeeId: "a", date: "2026-09-09", creditMinutes: 2 * 60,
            confirmedAt: "2026-01-01T00:00:00Z", confirmedBy: "manager",
        }];

        expect(validatePlannerState(state, "2026-01-01")).toContainEqual(expect.objectContaining({
            severity: "error", category: "hours", employeeId: "a",
            message: expect.stringContaining("Reduce their contractual contribution by 1:00"),
        }));

        state.publicHolidayCredits[0] = {
            ...state.publicHolidayCredits[0]!, creditMinutes: null,
            confirmedAt: undefined, confirmedBy: undefined,
        };
        expect(validatePlannerState(state, "2026-01-01").some(({ message }) =>
            message.startsWith("Overtime is disabled"),
        )).toBe(false);
    });

    it("uses contractual contribution for weekly overtime while retaining scheduled boundaries", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 9;
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 7 * 60, allowOvertime: false,
            maxDaysPerWeek: 1,
        }];
        state.breakPolicy = {
            contractualContributionMode: "exclude-breaks",
            rules: [{ minimumShiftMinutes: 480, breakMinutes: 60 }],
        };
        state.shifts = [{
            id: "eight", employeeId: "a", date: "2026-09-07", start: "10:30", end: "18:30",
        }];

        const issues = validatePlannerState(state, "2026-01-01");
        expect(issues.some((issue) => issue.message.startsWith("Overtime is disabled"))).toBe(false);
        expect(issues.some((issue) => issue.message.includes("Maximum is"))).toBe(false);
    });
});

describe("business daily scheduling boundaries", () => {
    it("blocks shifts on an exceptional closure and validates custom opening hours", () => {
        const state = createInitialPlannerState();
        state.operatingExceptions = [
            { id: "closed", date: "2026-09-07", status: "closed" },
            { id: "custom", date: "2026-09-08", status: "custom", openTime: "12:00", closeTime: "18:00" },
        ];
        expect(validateShift(state, {
            id: "closed-shift", employeeId: "a", date: "2026-09-07", start: "10:30", end: "14:30",
        })).toContainEqual(expect.objectContaining({ severity: "error", category: "shift" }));
        expect(validateShift(state, {
            id: "early-shift", employeeId: "a", date: "2026-09-08", start: "10:30", end: "14:30",
        })).toContainEqual(expect.objectContaining({ severity: "error", category: "shift" }));
        expect(validateShift(state, {
            id: "valid-custom", employeeId: "a", date: "2026-09-08", start: "12:00", end: "16:00",
        }).some(({ severity }) => severity === "error")).toBe(false);
    });

    it("allows an eight-hour shift", () => {
        const state = createInitialPlannerState();
        const issues = validateShift(state, {
            id: "eight-hours",
            employeeId: "a",
            date: "2026-09-07",
            start: "10:30",
            end: "18:30",
        });

        expect(issues.some(({ message }) => message.includes("Maximum is"))).toBe(false);
    });

    it("rejects a shift longer than eight hours", () => {
        const state = createInitialPlannerState();
        const issues = validateShift(state, {
            id: "over-eight-hours",
            employeeId: "a",
            date: "2026-09-07",
            start: "10:30",
            end: "19:00",
        }, false, "2026-01-01");

        expect(issues).toContainEqual(expect.objectContaining({
            severity: "error",
            category: "hours",
            message: expect.stringContaining("Maximum is 8:00"),
        }));
    });

    it("allows incremental short drafts but blocks saving an undersized worked day", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 9;
        state.minimumScheduledMinutesPerDay = 4 * 60;
        const short = {
            id: "manual-short", employeeId: "a", date: "2026-09-07",
            start: "10:30", end: "11:30",
        };

        expect(validateShift(state, short).some(({ severity }) => severity === "error")).toBe(false);
        state.shifts = [{ ...short, end: "15:30" }];
        expect(validateShift(state, short).some(({ severity }) => severity === "error")).toBe(false);
        expect(validatePlannerState({ ...state, shifts: [short] }, "2026-01-01").some(({ severity, date }) =>
            severity === "error" && date === short.date,
        )).toBe(true);
    });
});

describe("employee maximum scheduled hours per day", () => {
    function dailyState(maximumScheduledMinutesPerDay?: number) {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 9;
        state.employees = [{
            ...state.employees[0]!, maximumScheduledMinutesPerDay,
        }];
        return state;
    }

    it("accepts totals below and exactly at the effective daily maximum", () => {
        const state = dailyState(8 * 60);
        state.shifts = [
            { id: "morning", employeeId: "a", date: "2026-09-07", start: "10:30", end: "14:30" },
            { id: "afternoon", employeeId: "a", date: "2026-09-07", start: "15:00", end: "19:00" },
        ];
        expect(validatePlannerState(state, "2026-01-01").some(({ message }) =>
            message.includes("scheduled hours on this day"),
        )).toBe(false);

        state.shifts[1] = { ...state.shifts[1]!, end: "18:30" };
        expect(validatePlannerState(state, "2026-01-01").some(({ message }) =>
            message.includes("scheduled hours on this day"),
        )).toBe(false);
    });

    it("rejects multiple shifts whose combined paid time exceeds the maximum", () => {
        const state = dailyState(8 * 60);
        state.shifts = [
            { id: "morning", employeeId: "a", date: "2026-09-07", start: "10:30", end: "14:30" },
            { id: "afternoon", employeeId: "a", date: "2026-09-07", start: "15:00", end: "19:30" },
        ];
        expect(validatePlannerState(state, "2026-01-01")).toContainEqual(expect.objectContaining({
            severity: "error", category: "hours", employeeId: "a",
            message: expect.stringContaining("8:30 scheduled hours"),
        }));
    });

    it("uses full scheduled span without inferred break deductions", () => {
        const state = dailyState(5.5 * 60);
        state.shifts = [{
            id: "break-adjusted", employeeId: "a", date: "2026-09-07",
            start: "10:30", end: "16:30",
        }];
        expect(validatePlannerState(state, "2026-01-01").some(({ message }) =>
            message.includes("scheduled hours on this day"),
        )).toBe(true);
    });

    it("applies employee-specific overrides while retaining the eight-hour default", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026; state.selectedMonth = 9;
        state.employees = [
            { ...state.employees[0]!, maximumScheduledMinutesPerDay: 4 * 60 },
            { ...state.employees[1]!, maximumScheduledMinutesPerDay: undefined },
        ];
        state.shifts = [
            { id: "a", employeeId: "a", date: "2026-09-07", start: "10:30", end: "15:30" },
            { id: "b", employeeId: "b", date: "2026-09-07", start: "10:30", end: "15:30" },
        ];
        const issues = validatePlannerState(state, "2026-01-01").filter(({ message }) =>
            message.includes("scheduled hours on this day"),
        );
        expect(issues).toHaveLength(1);
        expect(issues[0]?.employeeId).toBe("a");
    });
});

describe("employee weekly overtime", () => {
    function overtimeState(allowOvertime: boolean) {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 10;
        state.employees = [{
            ...state.employees[0]!,
            weeklyTargetMinutes: 4 * 60,
            allowOvertime,
            availability: { days: [1, 2, 3, 4, 5] },
        }];
        state.shifts = [{
            id: "overtime", employeeId: "a", date: "2026-10-05",
            start: "10:30", end: "15:30",
        }];
        return state;
    }

    it("reports allowed overtime as a warning and prohibited overtime as an error", () => {
        expect(validatePlannerState(overtimeState(true))).toContainEqual(expect.objectContaining({
            severity: "warning", weekStart: "2026-10-05",
            message: expect.stringContaining("1:00 hours of contractual contribution beyond"),
        }));
        expect(validatePlannerState(overtimeState(false))).toContainEqual(expect.objectContaining({
            severity: "error", weekStart: "2026-10-05",
            message: expect.stringContaining("Overtime is disabled"),
        }));
    });

    it("enforces overtime for a single-day employee while preserving its under-target exception", () => {
        const state = overtimeState(false);
        state.employees = [{ ...state.employees[0]!, availability: { days: [1] } }];

        expect(validatePlannerState(state)).toContainEqual(expect.objectContaining({
            severity: "error", weekStart: "2026-10-05",
            message: expect.stringContaining("Overtime is disabled"),
        }));
        state.shifts = [];
        expect(validatePlannerState(state).some(({ message }) => message.includes("under their weekly target")))
            .toBe(false);
    });

    it("uses the vacation-adjusted target and full scheduled duration, but does not reduce for sickness", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 10;
        state.employees = [{
            ...state.employees[0]!, weeklyTargetMinutes: 35 * 60, allowOvertime: false,
            maxDaysPerWeek: 5, availability: { days: [1, 2, 3, 4, 5] },
        }];
        state.vacations = [{ id: "vac", employeeId: "a", startDate: "2026-10-05", endDate: "2026-10-05" }];
        state.sicknesses = [{ id: "sick", employeeId: "a", startDate: "2026-10-06", endDate: "2026-10-06" }];
        state.shifts = [
            { id: "tue", employeeId: "a", date: "2026-10-07", start: "10:30", end: "18:30" },
            { id: "wed", employeeId: "a", date: "2026-10-08", start: "10:30", end: "18:30" },
            { id: "thu", employeeId: "a", date: "2026-10-09", start: "10:30", end: "18:30" },
            { id: "fri", employeeId: "a", date: "2026-10-10", start: "10:30", end: "16:30" },
        ];

        expect(validatePlannerState(state)).toContainEqual(expect.objectContaining({
            severity: "error", weekStart: "2026-10-05",
            message: expect.stringContaining("by 2:00"),
        }));
        state.vacations = [];
        expect(validatePlannerState(state).some(({ message }) => message.includes("Overtime is disabled")))
            .toBe(false);
    });

    it("allows incremental correction but rejects introducing or increasing prohibited overtime", () => {
        const baseline = overtimeState(false);
        baseline.shifts[0] = { ...baseline.shifts[0]!, end: "16:30" };
        const reduced = { ...baseline, shifts: [{ ...baseline.shifts[0]!, end: "15:30" }] };
        const increased = { ...baseline, shifts: [{ ...baseline.shifts[0]!, end: "17:30" }] };

        expect(validateShiftChange(
            baseline, reduced, reduced.shifts[0]!, baseline.shifts[0],
        ).some(({ message }) => message.startsWith("Overtime is disabled"))).toBe(false);
        expect(validateShiftChange(
            baseline, increased, increased.shifts[0]!, baseline.shifts[0],
        )).toContainEqual(expect.objectContaining({
            severity: "error", message: expect.stringContaining("Overtime is disabled"),
        }));
    });
});

describe("Store Hours shift validation", () => {
    it("rejects shifts on closed days and outside a changed operating interval", () => {
        const storeHours = cloneStoreHours(DEFAULT_STORE_HOURS);
        storeHours.days = storeHours.days.map((day) => day.dayOfWeek === 1
            ? { dayOfWeek: 1, isOpen: true, openTime: "09:00", closeTime: "18:00" }
            : day.dayOfWeek === 3
                ? { dayOfWeek: 3, isOpen: false }
                : day);
        const state = createInitialPlannerState([], undefined, [], storeHours);

        expect(validateShift(state, {
            id: "outside", employeeId: "a", date: "2026-09-21",
            start: "08:30", end: "12:30",
        })).toContainEqual(expect.objectContaining({
            category: "shift",
            message: "Shift must stay within store hours 09:00–18:00.",
        }));
        expect(validateShift(state, {
            id: "closed", employeeId: "a", date: "2026-09-23",
            start: "10:30", end: "14:30",
        })).toContainEqual(expect.objectContaining({
            category: "shift",
            message: "The store is closed on this day.",
        }));
    });
});

describe("cross-month scheduling validation scope", () => {
    function issuesForWeek(
        state: ReturnType<typeof createInitialPlannerState>,
        weekStart: string,
        weekEnd: string,
    ) {
        return validatePlannerState(state, "2026-01-01").filter((issue) =>
            (issue.date !== undefined && issue.date >= weekStart && issue.date <= weekEnd) ||
            issue.weekStart === weekStart,
        );
    }

    it("returns identical shift, daily, weekly, and coverage issues across a month boundary", () => {
        const state = createInitialPlannerState();
        state.employees = state.employees.map((employee) => employee.id === "a"
            ? {
                ...employee,
                maxDaysPerWeek: 1,
                availability: { ...employee.availability, earliestStart: "10:30" },
            }
            : employee);
        state.vacations = [{
            id: "boundary-vacation", employeeId: "a",
            startDate: "2026-12-02", endDate: "2026-12-02",
        }];
        state.shifts = [
            { id: "november", employeeId: "a", date: "2026-11-30", start: "10:30", end: "15:30" },
            { id: "availability", employeeId: "a", date: "2026-12-01", start: "09:00", end: "12:00" },
            { id: "vacation", employeeId: "a", date: "2026-12-02", start: "10:30", end: "15:30" },
            { id: "daily-one", employeeId: "a", date: "2026-12-03", start: "10:30", end: "15:30" },
            { id: "daily-two", employeeId: "a", date: "2026-12-03", start: "15:30", end: "19:30" },
        ];

        state.selectedYear = 2026;
        state.selectedMonth = 11;
        const novemberIssues = issuesForWeek(state, "2026-11-30", "2026-12-06");

        state.selectedMonth = 12;
        const decemberIssues = issuesForWeek(state, "2026-11-30", "2026-12-06");

        expect(decemberIssues).toEqual(novemberIssues);
        expect(decemberIssues).toEqual(expect.arrayContaining([
            expect.objectContaining({ date: "2026-12-01", category: "availability" }),
            expect.objectContaining({ date: "2026-12-02", message: expect.stringContaining("vacation") }),
            expect.objectContaining({ date: "2026-12-03", message: expect.stringContaining("scheduled hours") }),
            expect.objectContaining({ weekStart: "2026-11-30", message: expect.stringContaining("works 4 days") }),
            expect.objectContaining({ weekStart: "2026-11-30", message: expect.stringContaining("contractual contribution") }),
            expect.objectContaining({ date: "2026-12-04", category: "coverage" }),
        ]));
    });

    it("returns identical issues across a year boundary", () => {
        const state = createInitialPlannerState([
            { id: "closed-sunday", employeeId: "a", date: "2027-01-03", start: "10:30", end: "15:30" },
        ]);

        state.selectedYear = 2026;
        state.selectedMonth = 12;
        const decemberIssues = issuesForWeek(state, "2026-12-28", "2027-01-03");

        state.selectedYear = 2027;
        state.selectedMonth = 1;
        const januaryIssues = issuesForWeek(state, "2026-12-28", "2027-01-03");

        expect(januaryIssues).toEqual(decemberIssues);
        expect(januaryIssues).toContainEqual(expect.objectContaining({
            date: "2027-01-03",
            category: "shift",
            message: "The store is closed on this day.",
        }));
    });

    it("includes existing closed-day shifts with Sunday-open, Monday-closed, nonconsecutive hours", () => {
        const state = createInitialPlannerState(
            [
                { id: "closed-monday", employeeId: "a", date: "2026-11-30", start: "10:30", end: "15:30" },
                { id: "open-sunday", employeeId: "a", date: "2026-12-06", start: "10:30", end: "15:30" },
            ],
            undefined,
            undefined,
            { days: [
                { dayOfWeek: 1, isOpen: false },
                { dayOfWeek: 2, isOpen: true, openTime: "10:30", closeTime: "20:30" },
                { dayOfWeek: 3, isOpen: false },
                { dayOfWeek: 4, isOpen: true, openTime: "10:30", closeTime: "20:30" },
                { dayOfWeek: 5, isOpen: false },
                { dayOfWeek: 6, isOpen: false },
                { dayOfWeek: 0, isOpen: true, openTime: "10:30", closeTime: "20:30" },
            ] },
        );

        state.selectedYear = 2026;
        state.selectedMonth = 11;
        const novemberIssues = issuesForWeek(state, "2026-11-30", "2026-12-06");
        state.selectedMonth = 12;
        const decemberIssues = issuesForWeek(state, "2026-11-30", "2026-12-06");

        expect(decemberIssues).toEqual(novemberIssues);
        expect(decemberIssues).toContainEqual(expect.objectContaining({
            date: "2026-11-30", message: "The store is closed on this day.",
        }));
        expect(decemberIssues).toContainEqual(expect.objectContaining({
            date: "2026-12-06", message: expect.stringContaining("not available"),
        }));
    });

    it("revalidates supplied working schedules after add, move, resize, and delete", () => {
        const base = createInitialPlannerState([
            { id: "working", employeeId: "a", date: "2026-11-30", start: "10:30", end: "15:30" },
        ]);
        base.selectedYear = 2026;
        base.selectedMonth = 11;

        const added = { ...base, shifts: [
            ...base.shifts,
            { id: "added", employeeId: "a", date: "2026-12-01", start: "09:00", end: "12:00" },
        ] };
        expect(issuesForWeek(added, "2026-11-30", "2026-12-06")).toContainEqual(
            expect.objectContaining({ date: "2026-12-01", category: "shift" }),
        );

        const moved = { ...base, shifts: [{ ...base.shifts[0]!, date: "2026-12-06" }] };
        expect(issuesForWeek(moved, "2026-11-30", "2026-12-06")).toContainEqual(
            expect.objectContaining({ date: "2026-12-06", message: "The store is closed on this day." }),
        );

        const resized = { ...base, shifts: [{ ...base.shifts[0]!, end: "19:00" }] };
        expect(issuesForWeek(resized, "2026-11-30", "2026-12-06")).toContainEqual(
            expect.objectContaining({ date: "2026-11-30", message: expect.stringContaining("Maximum is 8:00") }),
        );

        const deleted = { ...base, shifts: [] };
        expect(issuesForWeek(deleted, "2026-11-30", "2026-12-06").some(({ employeeId, date }) =>
            employeeId === "a" && date === "2026-11-30",
        )).toBe(false);
        expect(base.shifts).toHaveLength(1);
    });
});

describe("monthly target guidance", () => {
    it("reports a visible adjusted-monthly-target difference when weekly checks do not", () => {
        const state = createInitialPlannerState();
        state.selectedYear = 2026;
        state.selectedMonth = 9;
        const employee = state.employees[0]!;
        state.employees = [{ ...employee, weeklyTargetMinutes: 60 }];
        state.shifts = [{
            id: "monthly-overage",
            employeeId: employee.id,
            date: "2026-09-01",
            start: "10:30",
            end: "15:00",
        }];

        expect(validatePlannerState(state)).toContainEqual(expect.objectContaining({
            severity: "warning",
            category: "hours",
            employeeId: employee.id,
            message: expect.stringContaining("adjusted monthly target"),
        }));
    });
});
