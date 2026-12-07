import {
    formatDifferenceMinutes,
    formatMinutes,
} from "../services/hoursService";
import { employeeFullName } from "../services/employeeIdentity";
import { employeesForPlanningPeriod } from "../services/teamService";
import type {
    EmployeeWeekSummary,
    PlannerState,
} from "../types/planning";

export function renderPlannerWeeklyOverview(
    state: PlannerState,
    summaries: EmployeeWeekSummary[],
    focus: { employeeId: string; weekStart: string } | null = null,
): string {
    const weekStarts = [
        ...new Set(summaries.map(({ weekStart }) => weekStart)),
    ];

    return `
        <section class="weekly-hours planner-overview">
            <div class="summary-heading">
                <p class="section-label">
                    Contract hours
                </p>

                <h2>
                    Weekly overview
                </h2>
            </div>

            <div class="week-list">
                ${weekStarts.map(
                    (weekStart) => renderWeek(state, summaries, weekStart, focus),
                ).join("")}
            </div>
        </section>
    `;
}

function renderWeek(
    state: PlannerState,
    summaries: EmployeeWeekSummary[],
    weekStart: string,
    focus: { employeeId: string; weekStart: string } | null,
): string {
    const weekSummaries = summaries.filter(
        (summary) => summary.weekStart === weekStart,
    );
    const firstSummary = weekSummaries[0];
    if (!firstSummary) return "";

    return `
        <article class="week-card">
            <div class="week-card-header">
                <strong>
                    ${formatShortDate(firstSummary.weekStart)}
                    –
                    ${formatShortDate(firstSummary.weekEnd)}
                </strong>

                ${firstSummary.partialMonthWeek ? `
                    <span class="partial-week-label">
                        Partial month week
                    </span>
                ` : ""}
            </div>

            <div class="week-employees">
                ${employeesForPlanningPeriod(state.employees, state.shifts,
                    firstSummary.weekStart, firstSummary.weekEnd).map((employee) => {
                    const summary = weekSummaries.find(
                        ({ employeeId }) => employeeId === employee.id,
                    );
                    if (!summary) return "";

                    return `
                        <div class="week-employee${summary.differenceMinutes<0?" week-employee--under":summary.differenceMinutes>0?" week-employee--over":""}${focus?.weekStart===weekStart&&focus.employeeId===employee.id?" week-employee--focused":focus?.weekStart===weekStart?" week-employee--context":""}">
                            <span>${employeeFullName(employee)}</span>
                            <strong>
                                ${formatMinutes(summary.contractualContributionMinutes)}
                                / ${formatMinutes(summary.targetMinutes)}
                            </strong>
                            <small>
                                ${employee.availability.days.length === 1
                                    ? `${summary.daysWorked} day${summary.daysWorked === 1 ? "" : "s"}`
                                    : firstSummary.partialMonthWeek
                                        ? "partial"
                                        : formatDifferenceMinutes(summary.differenceMinutes)}
                            </small>
                            ${summary.scheduledMinutes !== summary.contractualContributionMinutes
                                ? `<small>${formatMinutes(summary.scheduledMinutes)} scheduled</small>` : ""}
                            <div class="week-employee-shifts">${state.shifts.filter(s=>s.employeeId===employee.id&&s.date>=summary.weekStart&&s.date<=summary.weekEnd).map(s=>`<div><span>${s.date.slice(5)} · ${s.start}–${s.end}</span>${focus?.weekStart===weekStart&&focus.employeeId===employee.id?`<button type="button" data-adjust-shift="${s.id}" data-adjust-minutes="-30" aria-label="Shorten shift by 30 minutes">−30m</button><button type="button" data-adjust-shift="${s.id}" data-adjust-minutes="30" aria-label="Extend shift by 30 minutes">+30m</button>`:""}</div>`).join("")}</div>
                        </div>
                    `;
                }).join("")}
            </div>
        </article>
    `;
}

function formatShortDate(date: string): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Intl.DateTimeFormat("en", {
        month: "short",
        day: "numeric",
    }).format(new Date(year, month - 1, day));
}
