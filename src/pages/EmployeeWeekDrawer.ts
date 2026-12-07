import { employeeFullName } from "../services/employeeIdentity";
import { formatDifferenceMinutes, formatMinutes } from "../services/hoursService";
import type { EmployeeWeekSummary, PlannerState } from "../types/planning";

function escapeHtml(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;")
        .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function shortDate(date: string): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Intl.DateTimeFormat("en", { month: "short", day: "numeric" })
        .format(new Date(year, month - 1, day));
}

export function renderEmployeeWeekDrawer(
    state: PlannerState,
    summaries: EmployeeWeekSummary[],
    weekStart: string,
    open: boolean,
    search: string,
    placement: "page" | "workspace",
): string {
    const weekEnd = summaries.find((summary) => summary.weekStart === weekStart)?.weekEnd ?? addDays(weekStart, 6);
    const normalizedSearch = search.trim().toLocaleLowerCase();
    const employees = state.employees.filter(({ status }) => status === "active")
        .sort((left, right) => employeeFullName(left).localeCompare(employeeFullName(right)));
    return `<aside class="employee-week-drawer employee-week-drawer--${placement}" data-employee-drawer ${open ? "" : "hidden"}
        aria-labelledby="employee-week-drawer-title">
        <div class="employee-week-drawer-header">
            <div><p class="section-label">Employees</p><h2 id="employee-week-drawer-title">${shortDate(weekStart)} – ${shortDate(weekEnd)}</h2></div>
            <button type="button" data-close-employees aria-label="Close Employees">×</button>
        </div>
        <label class="employee-week-search">
            <span class="sr-only">Search employees</span>
            <input type="search" value="${escapeHtml(search)}" placeholder="Search employees…" data-employee-search>
        </label>
        <div class="employee-week-list">
            ${employees.map((employee) => {
                const name = employeeFullName(employee);
                const summary = summaries.find((candidate) => candidate.weekStart === weekStart && candidate.employeeId === employee.id);
                const scheduled = summary?.scheduledMinutes ?? 0;
                const contractual = summary?.contractualContributionMinutes ?? 0;
                const target = summary?.targetMinutes ?? employee.weeklyTargetMinutes;
                const difference = contractual - target;
                const status = difference < 0 ? "under" : difference > 0 ? "over" : "target";
                const statusText = difference < 0 ? `${formatDifferenceMinutes(difference)} under target`
                    : difference > 0 ? `${formatDifferenceMinutes(difference)} over target` : "Target satisfied";
                return `<article class="employee-week-card employee-week-card--${status}"
                    data-employee-card data-employee-name="${escapeHtml(name.toLocaleLowerCase())}"
                    ${normalizedSearch && !name.toLocaleLowerCase().includes(normalizedSearch) ? "hidden" : ""}>
                    <div class="employee-week-card-heading"><strong>${escapeHtml(name)}</strong><span>${statusText}</span></div>
                    <div class="employee-week-hours"><span><small>Scheduled</small><strong>${formatMinutes(scheduled)}</strong></span>
                        <span><small>Contractual</small><strong>${formatMinutes(contractual)}</strong></span>
                        <span><small>Target</small><strong>${formatMinutes(target)}</strong></span>
                        <span><small>Difference</small><strong>${formatDifferenceMinutes(difference)}</strong></span></div>
                </article>`;
            }).join("")}
        </div>
    </aside>`;
}

function addDays(date: string, days: number): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}
