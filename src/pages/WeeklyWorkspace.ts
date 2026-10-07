import { employeeFullName } from "../services/employeeIdentity";
import { getOpenOperatingDays, getOperatingHoursForDate } from "../services/storeHoursService";
import type { PlannerState } from "../types/planning";

const DAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

function escapeHtml(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;")
        .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function addDays(date: string, days: number): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function dateForWeekday(weekStart: string, weekday: number): string {
    return addDays(weekStart, weekday === 0 ? 6 : weekday - 1);
}

function shortDate(date: string): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Intl.DateTimeFormat("en", { month: "short", day: "numeric" })
        .format(new Date(year, month - 1, day));
}

export function renderWeeklyWorkspace(state: PlannerState, weekStart: string): string {
    const openDays = getOpenOperatingDays(state.storeHours);
    const weekEnd = addDays(weekStart, 6);
    return `<dialog class="weekly-workspace-dialog" id="weekly-workspace-dialog"
        aria-labelledby="weekly-workspace-title">
        <div class="weekly-workspace-header">
            <div><p class="section-label">Weekly workspace</p>
                <h2 id="weekly-workspace-title">${shortDate(weekStart)} – ${shortDate(weekEnd)}</h2>
                <span>Select a day to open Day Planning.</span></div>
            <button type="button" class="weekly-workspace-close" data-close-weekly-workspace
                aria-label="Close weekly workspace">×</button>
        </div>
        <div class="weekly-workspace-scroll">
            <div class="weekly-workspace-days" style="--weekly-columns:${openDays.length}">
                ${openDays.map((weekday) => renderDay(state, dateForWeekday(weekStart, weekday), weekday)).join("")}
            </div>
        </div>
    </dialog>`;
}

function renderDay(state: PlannerState, date: string, weekday: number): string {
    const operating = getOperatingHoursForDate(state.storeHours, date);
    const shifts = state.shifts.filter((shift) => shift.date === date)
        .sort((left, right) => left.start.localeCompare(right.start));
    return `<section class="weekly-workspace-day">
        <button type="button" class="weekly-workspace-day-header" data-open-week-day="${date}">
            <span>${DAY_LABELS[weekday]}</span><strong>${shortDate(date)}</strong>
            <small>${operating ? `${escapeHtml(operating.open)}–${escapeHtml(operating.close)}` : "Closed"}</small>
        </button>
        <div class="weekly-workspace-shifts">
            ${shifts.length ? shifts.map((shift) => {
                const employee = state.employees.find(({ id }) => id === shift.employeeId);
                return `<article class="weekly-workspace-shift">
                    <strong>${escapeHtml(employee ? employeeFullName(employee) : shift.employeeId)}</strong>
                    <span>${escapeHtml(shift.start)}–${escapeHtml(shift.end)}</span>
                </article>`;
            }).join("") : `<span class="weekly-workspace-empty">No shifts</span>`}
        </div>
    </section>`;
}
