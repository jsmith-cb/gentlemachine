import {
    cloneStoreHours,
    isValidBusinessCalendarEvent,
    isValidBusinessOperatingException,
    isValidStoreHours,
} from "../services/storeHoursService";

import type {
    BreakPolicy,
    BreakPolicyRule,
    BusinessCalendarEvent,
    BusinessOperatingException,
    Employee,
    EmployeePublicHolidayCredit,
    StoreHours,
    StoreOperatingDay,
    Weekday,
} from "../types/planning";
import {
    confirmDiscardUnsavedChanges,
    formValueSignature,
} from "../components/UnsavedChanges";
import type { PageChangeGuard } from "../components/UnsavedChanges";
import type { CrewApplicationStore } from "../state/CrewApplicationStore";
import {
    isValidBusinessSchedulingPolicy,
    isValidEmployeeMaximumScheduledMinutesPerDay,
    MAXIMUM_SCHEDULING_BOUNDARY_MINUTES,
    MINIMUM_SCHEDULING_BOUNDARY_MINUTES,
    SCHEDULING_BOUNDARY_INCREMENT_MINUTES,
} from "../services/schedulingPolicyService";
import {
    calculateShiftDurations,
    cloneBreakPolicy,
    isValidBreakPolicy,
    SUPPORTED_BREAK_DURATIONS_MINUTES,
    sortBreakPolicyRules,
} from "../services/breakPolicyService";
import { MAXIMUM_STANDARD_SHIFT_MINUTES } from "../services/shiftDurationPolicy";
import { formatMinutes } from "../services/hoursService";

const BREAK_POLICY_STANDARD_SHIFT_INCREMENT_MINUTES = 30;

const DAYS: Array<{ dayOfWeek: Weekday; label: string }> = [
    { dayOfWeek: 1, label: "Monday" },
    { dayOfWeek: 2, label: "Tuesday" },
    { dayOfWeek: 3, label: "Wednesday" },
    { dayOfWeek: 4, label: "Thursday" },
    { dayOfWeek: 5, label: "Friday" },
    { dayOfWeek: 6, label: "Saturday" },
    { dayOfWeek: 0, label: "Sunday" },
];

function escapeHtml(value: string): string {
    return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function dayConfiguration(storeHours: StoreHours, dayOfWeek: Weekday): StoreOperatingDay {
    return storeHours.days.find((day) => day.dayOfWeek === dayOfWeek) ??
        { dayOfWeek, isOpen: false };
}

function renderBusinessCalendarEntries(
    events: readonly BusinessCalendarEvent[],
    exceptions: readonly BusinessOperatingException[],
    credits: readonly EmployeePublicHolidayCredit[],
): string {
    const dates = [...new Set([
        ...events.map(({ date }) => date),
        ...exceptions.map(({ date }) => date),
    ])].sort();
    if (dates.length === 0) return `<p class="business-calendar-empty">No calendar entries yet.</p>`;
    return dates.map((date) => {
        const dateEvents = events.filter((event) => event.date === date)
            .sort((left, right) => left.name.localeCompare(right.name));
        const exception = exceptions.find((candidate) => candidate.date === date);
        const hours = exception?.status === "custom"
            ? `${exception.openTime}–${exception.closeTime}`
            : exception?.status === "closed" ? "Closed" : exception ? "Normal hours" : "";
        const holiday = dateEvents.some(({ classification }) => classification === "public-holiday");
        const dateCredits = credits.filter((credit) => credit.date === date);
        const unresolved = dateCredits.filter(({ creditMinutes }) => creditMinutes === null).length;
        return `<article class="business-calendar-entry">
            <time datetime="${escapeHtml(date)}">${escapeHtml(date)}</time>
            <div class="business-calendar-entry-content">
                ${dateEvents.map((event) => `<div class="business-calendar-item">
                    <span><strong>${escapeHtml(event.name)}</strong><small>${event.classification === "public-holiday" ? "Public holiday" : "Business event"}</small></span>
                    <span class="business-calendar-item-actions"><button type="button" data-edit-calendar-event="${escapeHtml(event.id)}" aria-label="Edit ${escapeHtml(event.name)}">Edit</button><button type="button" data-delete-calendar-event="${escapeHtml(event.id)}" aria-label="Delete ${escapeHtml(event.name)}">×</button></span>
                </div>`).join("")}
                ${exception ? `<div class="business-calendar-item business-calendar-item--hours">
                    <span><strong>${escapeHtml(hours)}</strong><small>Operating hours</small></span>
                    <span class="business-calendar-item-actions"><button type="button" data-edit-operating-exception="${escapeHtml(exception.id)}" aria-label="Edit operating exception for ${date}">Edit</button><button type="button" data-delete-operating-exception="${escapeHtml(exception.id)}" aria-label="Delete operating exception for ${date}">×</button></span>
                </div>` : ""}
            </div>
            <div class="business-calendar-entry-actions">
                ${holiday ? `<button type="button" class="secondary-button" data-resolve-holiday="${date}">${unresolved > 0 ? `Resolve credits (${unresolved} unresolved)` : "Review credits"}</button>` : ""}
            </div>
        </article>`;
    }).join("");
}

function renderHolidayResolutionDialog(
    date: string,
    employees: readonly Employee[],
    credits: readonly EmployeePublicHolidayCredit[],
): string {
    const active = employees.filter(({ status }) => status === "active");
    return `<div class="holiday-resolution-backdrop">
        <section class="holiday-resolution-dialog" role="dialog" aria-modal="true" aria-labelledby="holiday-resolution-title">
            <header><div><p class="section-label">Public holiday</p>
                <h4 id="holiday-resolution-title">Contractual credits · ${escapeHtml(date)}</h4>
                <p>Confirm each applicable employee's contractual credit. Zero is an explicit decision; unresolved is not treated as zero.</p></div>
                <button type="button" data-close-holiday-resolution aria-label="Close holiday credit resolution">×</button></header>
            <form id="holiday-resolution-form">
                <div class="holiday-resolution-list">${active.map((employee) => {
                    const credit = credits.find((candidate) =>
                        candidate.employeeId === employee.id && candidate.date === date);
                    if (!credit) return "";
                    const status = credit.creditMinutes === null ? "unresolved"
                        : credit.creditMinutes === 0 ? "zero" : "credit";
                    return `<div class="holiday-resolution-row">
                        <div><strong>${escapeHtml(`${employee.firstName} ${employee.lastName}`)}</strong>
                            <small>Weekly target ${formatMinutes(employee.weeklyTargetMinutes)}</small></div>
                        <label><span>Resolution</span><select name="status-${employee.id}">
                            <option value="unresolved" ${status === "unresolved" ? "selected" : ""}>Unresolved</option>
                            <option value="zero" ${status === "zero" ? "selected" : ""}>Confirmed zero</option>
                            <option value="credit" ${status === "credit" ? "selected" : ""}>Confirmed credit</option>
                        </select></label>
                        <label><span>Credit minutes</span><input type="number" min="0" step="1"
                            name="minutes-${employee.id}" value="${credit.creditMinutes && credit.creditMinutes > 0 ? credit.creditMinutes : ""}"
                            placeholder="Minutes"></label>
                    </div>`;
                }).join("")}</div>
                <div class="settings-actions"><button class="primary-button" type="submit">Save holiday credits</button></div>
            </form>
        </section>
    </div>`;
}

export function renderSettingsPage(
    container: HTMLElement,
    applicationStore: CrewApplicationStore,
): PageChangeGuard {
    const canonical = applicationStore.getReadyData();
    let storeHours = cloneStoreHours(canonical.settings.storeHours);
    let softRules = structuredClone(canonical.settings.softRules);
    let minimumScheduledMinutesPerDay = canonical.settings.minimumScheduledMinutesPerDay;
    let maximumScheduledMinutesPerDay = canonical.settings.maximumScheduledMinutesPerDay;
    let breakPolicy = cloneBreakPolicy(canonical.settings.breakPolicy);
    let calendarEvents = structuredClone(canonical.calendarEvents);
    let operatingExceptions = structuredClone(canonical.operatingExceptions);
    let publicHolidayCredits = structuredClone(canonical.publicHolidayCredits);
    const employees = structuredClone(canonical.employees);
    let editingCalendarEventId: string | null = null;
    let editingOperatingExceptionId: string | null = null;
    let resolvingHolidayDate: string | null = null;
    let storeHoursBaseline = "";
    let softRulesBaseline = "";
    let automationBaseline = "";
    let breakPolicyBaseline = "";

    function render(): void {
        const editingCalendarEvent = calendarEvents.find(({ id }) => id === editingCalendarEventId);
        const editingOperatingException = operatingExceptions.find(
            ({ id }) => id === editingOperatingExceptionId,
        );
        container.innerHTML = `
            <section class="settings-page">
                <div class="planner-intro">
                    <div>
                        <p class="section-label">Business configuration</p>
                        <h2>Settings</h2>
                    </div>
                </div>

                <form class="store-hours-settings" id="store-hours-form">
                    <details class="settings-collapsible">
                        <summary class="settings-section-heading">
                            <span>
                                <h3>Store Hours</h3>
                                <p>Tell PP_Crew when the business is normally open.</p>
                            </span>
                        </summary>

                        <div class="store-hours-days">
                            ${DAYS.map(({ dayOfWeek, label }) => {
                                const day = dayConfiguration(storeHours, dayOfWeek);
                                const openTime = day.isOpen ? day.openTime : "10:30";
                                const closeTime = day.isOpen ? day.closeTime : "20:30";
                                return `
                                    <fieldset class="store-hours-day" data-store-day="${dayOfWeek}">
                                        <legend>${label}</legend>
                                        <label class="store-day-toggle">
                                            <input type="checkbox" name="open-${dayOfWeek}" ${day.isOpen ? "checked" : ""}>
                                            <span>Open</span>
                                        </label>
                                        <div class="store-day-times">
                                            <label>
                                                <span>Opens</span>
                                                <input type="time" name="start-${dayOfWeek}" value="${escapeHtml(openTime)}"
                                                    ${day.isOpen ? "" : "disabled"} required>
                                            </label>
                                            <span aria-hidden="true">–</span>
                                            <label>
                                                <span>Closes</span>
                                                <input type="time" name="end-${dayOfWeek}" value="${escapeHtml(closeTime)}"
                                                    ${day.isOpen ? "" : "disabled"} required>
                                            </label>
                                        </div>
                                        <span class="store-day-closed" ${day.isOpen ? "hidden" : ""}>Closed</span>
                                    </fieldset>
                                `;
                            }).join("")}
                        </div>

                        <div class="settings-actions">
                            <p class="settings-feedback" role="status"></p>
                            <button class="primary-button" type="submit">Save Store Hours</button>
                        </div>
                    </details>
                </form>

                <section class="store-hours-settings business-calendar-settings" aria-labelledby="business-calendar-title">
                    <div class="settings-section-heading">
                        <div>
                            <h3 id="business-calendar-title">Business calendar</h3>
                            <p>Add public holidays and business events, then define date-specific opening hours when needed.</p>
                        </div>
                    </div>
                    <div class="business-calendar-columns">
                        <form id="calendar-event-form" class="business-calendar-form">
                            <div class="business-calendar-form-heading"><h4>Calendar event</h4><p>Mark dates your team should know about.</p></div>
                            <label><span>Date</span><input type="date" name="date" value="${editingCalendarEvent?.date ?? ""}" required></label>
                            <label><span>Name</span><input type="text" name="name" maxlength="120" value="${escapeHtml(editingCalendarEvent?.name ?? "")}" required></label>
                            <label><span>Type</span><select name="classification">
                                <option value="business-event" ${editingCalendarEvent?.classification === "business-event" ? "selected" : ""}>Business event</option>
                                <option value="public-holiday" ${editingCalendarEvent?.classification === "public-holiday" ? "selected" : ""}>Public holiday</option>
                            </select></label>
                            <button class="secondary-button" type="submit">${editingCalendarEvent ? "Update event" : "Add event"}</button>
                        </form>
                        <form id="operating-exception-form" class="business-calendar-form">
                            <div class="business-calendar-form-heading"><h4>Operating hours</h4><p>Override normal Store Hours for one date.</p></div>
                            <label><span>Date</span><input type="date" name="date" value="${editingOperatingException?.date ?? ""}" required></label>
                            <label><span>Hours</span><select name="status">
                                <option value="closed" ${editingOperatingException?.status === "closed" ? "selected" : ""}>Closed</option>
                                <option value="custom" ${editingOperatingException?.status === "custom" ? "selected" : ""}>Custom hours</option>
                                <option value="standard" ${editingOperatingException?.status === "standard" ? "selected" : ""}>Use normal hours</option>
                            </select></label>
                            <div class="business-calendar-custom-hours" hidden>
                                <label><span>Opens</span><input type="time" name="openTime" value="${editingOperatingException?.status === "custom" ? editingOperatingException.openTime : "10:30"}"></label>
                                <label><span>Closes</span><input type="time" name="closeTime" value="${editingOperatingException?.status === "custom" ? editingOperatingException.closeTime : "20:30"}"></label>
                            </div>
                            <button class="secondary-button" type="submit">Save exception</button>
                        </form>
                    </div>
                    <p class="settings-feedback" data-calendar-feedback role="status"></p>
                    <div class="business-calendar-list">
                        ${renderBusinessCalendarEntries(calendarEvents, operatingExceptions, publicHolidayCredits)}
                    </div>
                    ${resolvingHolidayDate ? renderHolidayResolutionDialog(
                        resolvingHolidayDate, employees, publicHolidayCredits,
                    ) : ""}
                </section>

                <form class="store-hours-settings soft-rules-settings" id="soft-rules-form">
                    <div class="settings-section-heading">
                        <div>
                            <h3>Soft Rules</h3>
                            <p>Set scheduling outcomes Crew should try to achieve.</p>
                        </div>
                    </div>
                    <label class="soft-rule-option">
                        <input type="checkbox" name="oneWeekendOffPerMonth"
                            ${softRules.oneWeekendOffPerMonth ? "checked" : ""}>
                        <span>
                            <strong>One weekend off per month</strong>
                            <small>Help give each team member at least one weekend off each month.</small>
                        </span>
                    </label>
                    <div class="settings-actions">
                        <p class="settings-feedback" role="status"></p>
                        <button class="primary-button" type="submit">Save Soft Rules</button>
                    </div>
                </form>

                <form class="store-hours-settings" id="automation-settings-form">
                    <div class="settings-section-heading">
                        <div>
                            <h3>Daily scheduling boundaries</h3>
                            <p>Set the shortest and longest total scheduled time for an Employee on a worked day.</p>
                        </div>
                    </div>
                    <label class="soft-rule-option">
                        <span>
                            <strong>Minimum hours per day</strong>
                            <small>Combined shifts for an Employee must reach this total on any day they work.</small>
                        </span>
                        <select class="automation-duration-select" name="minimumScheduledMinutesPerDay" required>
                            ${Array.from(
                                { length: (MAXIMUM_SCHEDULING_BOUNDARY_MINUTES - MINIMUM_SCHEDULING_BOUNDARY_MINUTES) /
                                    SCHEDULING_BOUNDARY_INCREMENT_MINUTES + 1 },
                                (_, index) => MINIMUM_SCHEDULING_BOUNDARY_MINUTES +
                                    index * SCHEDULING_BOUNDARY_INCREMENT_MINUTES,
                            ).map((minutes) => `<option value="${minutes}" ${minutes === minimumScheduledMinutesPerDay ? "selected" : ""}>${formatDuration(minutes)}</option>`).join("")}
                        </select>
                    </label>
                    <label class="soft-rule-option">
                        <span>
                            <strong>Maximum hours per day</strong>
                            <small>Employees inherit this limit unless Team contains a more restrictive Employee maximum.</small>
                        </span>
                        <select class="automation-duration-select" name="maximumScheduledMinutesPerDay" required>
                            ${Array.from(
                                { length: (MAXIMUM_SCHEDULING_BOUNDARY_MINUTES - MINIMUM_SCHEDULING_BOUNDARY_MINUTES) /
                                    SCHEDULING_BOUNDARY_INCREMENT_MINUTES + 1 },
                                (_, index) => MINIMUM_SCHEDULING_BOUNDARY_MINUTES +
                                    index * SCHEDULING_BOUNDARY_INCREMENT_MINUTES,
                            ).map((minutes) => `<option value="${minutes}" ${minutes === maximumScheduledMinutesPerDay ? "selected" : ""}>${formatDuration(minutes)}</option>`).join("")}
                        </select>
                    </label>
                    <div class="settings-actions">
                        <p class="settings-feedback" role="status"></p>
                        <button class="primary-button" type="submit">Save Daily Boundaries</button>
                    </div>
                </form>

                <form class="store-hours-settings break-policy-settings" id="break-policy-form">
                    <div class="settings-section-heading">
                        <div>
                            <h3>Break policy</h3>
                            <p>Configure employee breaks and how they count toward contractual hours.</p>
                        </div>
                    </div>

                    <fieldset class="break-policy-mode">
                        <legend>Do breaks count toward contractual hours?</legend>
                        <label>
                            <input type="radio" name="contractualContributionMode" value="include-breaks"
                                ${breakPolicy.contractualContributionMode === "include-breaks" ? "checked" : ""}>
                            <span><strong>Yes, include breaks</strong><small>An 8-hour shift with a 1-hour break counts as 8 contractual hours.</small></span>
                        </label>
                        <label>
                            <input type="radio" name="contractualContributionMode" value="exclude-breaks"
                                ${breakPolicy.contractualContributionMode === "exclude-breaks" ? "checked" : ""}>
                            <span><strong>No, exclude breaks</strong><small>An 8-hour shift with a 1-hour break counts as 7 contractual hours.</small></span>
                        </label>
                    </fieldset>

                    <div class="break-policy-rules-heading">
                        <div>
                            <h4>Break rules</h4>
                            <p>Only the rule with the longest qualifying shift duration applies.</p>
                        </div>
                        <button class="secondary-button" type="button" data-add-break-rule>Add rule</button>
                    </div>
                    <p class="break-policy-rule-limit" data-break-rule-limit hidden>All standard shift durations are already assigned.</p>
                    <div class="break-policy-rules" data-break-policy-rules>
                        ${breakPolicyRuleRows(breakPolicy.rules)}
                    </div>

                    <details class="break-policy-preview settings-collapsible">
                        <summary class="break-preview-heading">
                            <div>
                                <h4>Calculation preview</h4>
                                <p>See how your current break policy affects scheduled hours.</p>
                            </div>
                        </summary>
                        <div data-break-policy-preview></div>
                    </details>

                    <div class="settings-actions">
                        <p class="settings-feedback" role="status"></p>
                        <button class="primary-button" type="submit">Save Break Policy</button>
                    </div>
                </form>
            </section>
        `;

        const form = container.querySelector<HTMLFormElement>("#store-hours-form");
        const softRulesForm = container.querySelector<HTMLFormElement>("#soft-rules-form");
        const automationForm = container.querySelector<HTMLFormElement>("#automation-settings-form");
        const breakPolicyForm = container.querySelector<HTMLFormElement>("#break-policy-form");
        const calendarEventForm = container.querySelector<HTMLFormElement>("#calendar-event-form");
        const operatingExceptionForm = container.querySelector<HTMLFormElement>("#operating-exception-form");
        if (!storeHoursBaseline) storeHoursBaseline = formValueSignature(form);
        if (!softRulesBaseline) softRulesBaseline = formValueSignature(softRulesForm);
        if (!automationBaseline) automationBaseline = formValueSignature(automationForm);
        if (!breakPolicyBaseline) breakPolicyBaseline = breakPolicyFormSignature(breakPolicyForm);
        form?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((toggle) => {
            toggle.addEventListener("change", () => {
                const fieldset = toggle.closest<HTMLElement>("[data-store-day]");
                if (!fieldset) return;
                fieldset.querySelectorAll<HTMLInputElement>('input[type="time"]').forEach((input) => {
                    input.disabled = !toggle.checked;
                });
                const closed = fieldset.querySelector<HTMLElement>(".store-day-closed");
                if (closed) closed.hidden = toggle.checked;
            });
        });

        const calendarFeedback = container.querySelector<HTMLElement>("[data-calendar-feedback]");
        const exceptionStatus = operatingExceptionForm?.querySelector<HTMLSelectElement>('[name="status"]');
        const refreshExceptionFields = (): void => {
            const fields = operatingExceptionForm?.querySelector<HTMLElement>(".business-calendar-custom-hours");
            if (fields) fields.hidden = exceptionStatus?.value !== "custom";
        };
        exceptionStatus?.addEventListener("change", refreshExceptionFields);
        refreshExceptionFields();

        calendarEventForm?.addEventListener("submit", async (event) => {
            event.preventDefault();
            const data = new FormData(calendarEventForm);
            const candidate: BusinessCalendarEvent = {
                id: editingCalendarEvent?.id ?? crypto.randomUUID(),
                date: String(data.get("date") ?? ""),
                name: String(data.get("name") ?? "").trim(),
                classification: String(data.get("classification")) as BusinessCalendarEvent["classification"],
            };
            if (!isValidBusinessCalendarEvent(candidate)) {
                if (calendarFeedback) calendarFeedback.textContent = "Enter a valid event date, name, and type.";
                return;
            }
            try {
                await applicationStore.saveCalendarEvent(candidate);
                publicHolidayCredits = structuredClone(
                    applicationStore.getReadyData().publicHolidayCredits,
                );
                calendarEvents = [...calendarEvents.filter(({ id }) => id !== candidate.id), candidate];
                editingCalendarEventId = null;
                render();
            } catch (error) {
                if (calendarFeedback) calendarFeedback.textContent = persistenceMessage(error, "Calendar event could not be saved.");
            }
        });

        operatingExceptionForm?.addEventListener("submit", async (event) => {
            event.preventDefault();
            const data = new FormData(operatingExceptionForm);
            const status = String(data.get("status"));
            const candidate: BusinessOperatingException = status === "custom" ? {
                id: editingOperatingException?.id ?? operatingExceptions.find(({ date }) => date === String(data.get("date")))?.id ?? crypto.randomUUID(),
                date: String(data.get("date") ?? ""), status: "custom",
                openTime: String(data.get("openTime") ?? ""),
                closeTime: String(data.get("closeTime") ?? ""),
            } : {
                id: editingOperatingException?.id ?? operatingExceptions.find(({ date }) => date === String(data.get("date")))?.id ?? crypto.randomUUID(),
                date: String(data.get("date") ?? ""),
                status: status as "closed" | "standard",
            };
            if (!isValidBusinessOperatingException(candidate)) {
                if (calendarFeedback) calendarFeedback.textContent = "Enter a valid date and opening hours.";
                return;
            }
            try {
                await applicationStore.saveOperatingException(candidate);
                operatingExceptions = [
                    ...operatingExceptions.filter(({ id, date }) =>
                        id !== candidate.id && date !== candidate.date), candidate,
                ];
                editingOperatingExceptionId = null;
                render();
            } catch (error) {
                if (calendarFeedback) calendarFeedback.textContent = persistenceMessage(error, "Operating exception could not be saved.");
            }
        });
        container.querySelectorAll<HTMLButtonElement>("[data-edit-calendar-event]").forEach((button) => {
            button.addEventListener("click", () => {
                editingCalendarEventId = button.dataset.editCalendarEvent ?? null;
                render();
            });
        });
        container.querySelectorAll<HTMLButtonElement>("[data-edit-operating-exception]").forEach((button) => {
            button.addEventListener("click", () => {
                editingOperatingExceptionId = button.dataset.editOperatingException ?? null;
                render();
            });
        });

        container.querySelectorAll<HTMLButtonElement>("[data-delete-calendar-event]").forEach((button) => {
            button.addEventListener("click", async () => {
                const id = button.dataset.deleteCalendarEvent;
                if (!id) return;
                const target = calendarEvents.find((event) => event.id === id);
                const dependent = target?.classification === "public-holiday" &&
                    publicHolidayCredits.some(({ date }) => date === target.date);
                try {
                    if (dependent) {
                        if (!window.confirm("Remove this public holiday and all of its employee credit resolutions? This cannot be undone.")) return;
                        await applicationStore.deleteCalendarEventAndApplicability(id);
                        publicHolidayCredits = publicHolidayCredits.filter(({ date }) => date !== target.date);
                    } else await applicationStore.deleteCalendarEvent(id);
                    calendarEvents = calendarEvents.filter((event) => event.id !== id);
                    render();
                } catch (error) {
                    if (calendarFeedback) calendarFeedback.textContent = persistenceMessage(
                        error, "Calendar event could not be deleted.",
                    );
                }
            });
        });
        container.querySelectorAll<HTMLButtonElement>("[data-resolve-holiday]").forEach((button) => {
            button.addEventListener("click", () => {
                resolvingHolidayDate = button.dataset.resolveHoliday ?? null;
                render();
            });
        });
        container.querySelector<HTMLButtonElement>("[data-close-holiday-resolution]")
            ?.addEventListener("click", () => { resolvingHolidayDate = null; render(); });
        container.querySelector<HTMLFormElement>("#holiday-resolution-form")
            ?.addEventListener("submit", async (event) => {
                event.preventDefault();
                if (!resolvingHolidayDate) return;
                const form = event.currentTarget as HTMLFormElement;
                const data = new FormData(form);
                const resolutions: Array<{ employeeId: string; creditMinutes: number | null }> = [];
                for (const employee of employees.filter(({ status }) => status === "active")) {
                    const status = String(data.get(`status-${employee.id}`) ?? "unresolved");
                    const raw = String(data.get(`minutes-${employee.id}`) ?? "").trim();
                    if (status === "credit" && (!raw || !/^\d+$/.test(raw))) {
                        if (calendarFeedback) calendarFeedback.textContent =
                            `Enter whole credit minutes for ${employee.firstName} ${employee.lastName}.`;
                        return;
                    }
                    resolutions.push({
                        employeeId: employee.id,
                        creditMinutes: status === "unresolved" ? null : status === "zero" ? 0 : Number(raw),
                    });
                }
                try {
                    await applicationStore.savePublicHolidayCreditResolutions(
                        resolvingHolidayDate, resolutions,
                    );
                    publicHolidayCredits = structuredClone(
                        applicationStore.getReadyData().publicHolidayCredits,
                    );
                    render();
                } catch (error) {
                    if (calendarFeedback) calendarFeedback.textContent = persistenceMessage(
                        error, "Holiday credits could not be saved.",
                    );
                }
            });
        container.querySelectorAll<HTMLButtonElement>("[data-delete-operating-exception]").forEach((button) => {
            button.addEventListener("click", async () => {
                const id = button.dataset.deleteOperatingException;
                if (!id) return;
                await applicationStore.deleteOperatingException(id);
                operatingExceptions = operatingExceptions.filter((exception) => exception.id !== id);
                render();
            });
        });

        form?.addEventListener("submit", async (event) => {
            event.preventDefault();
            const data = new FormData(form);
            const days: StoreOperatingDay[] = DAYS.map(({ dayOfWeek }) => {
                if (data.get(`open-${dayOfWeek}`) !== "on") {
                    return { dayOfWeek, isOpen: false };
                }
                return {
                    dayOfWeek,
                    isOpen: true,
                    openTime: String(data.get(`start-${dayOfWeek}`) ?? ""),
                    closeTime: String(data.get(`end-${dayOfWeek}`) ?? ""),
                };
            });
            const candidate: StoreHours = { days };
            if (!isValidStoreHours(candidate)) {
                const feedback = container.querySelector<HTMLElement>("#store-hours-form .settings-feedback");
                if (feedback) feedback.textContent = "Check that every open day has a valid opening time before its closing time.";
                return;
            }
            const feedback = container.querySelector<HTMLElement>("#store-hours-form .settings-feedback");
            const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
            if (submit) submit.disabled = true;
            if (feedback) feedback.textContent = "Saving Store Hours…";
            try {
                await applicationStore.saveBusinessSettings({
                    storeHours: candidate,
                    softRules,
                    minimumScheduledMinutesPerDay,
                    maximumScheduledMinutesPerDay,
                    breakPolicy,
                });
                storeHours = cloneStoreHours(candidate);
                storeHoursBaseline = formValueSignature(form);
                if (feedback) feedback.textContent = "Store Hours saved.";
            } catch (error) {
                if (feedback) feedback.textContent = persistenceMessage(error, "Store Hours could not be saved.");
            } finally {
                if (submit) submit.disabled = false;
            }
        });

        softRulesForm?.addEventListener(
            "submit",
            async (event) => {
                event.preventDefault();
                const form = event.currentTarget as HTMLFormElement;
                const candidate = {
                    oneWeekendOffPerMonth:
                        new FormData(form).get("oneWeekendOffPerMonth") === "on",
                };
                const feedback = container.querySelector<HTMLElement>("#soft-rules-form .settings-feedback");
                const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
                if (submit) submit.disabled = true;
                if (feedback) feedback.textContent = "Saving Soft Rules…";
                try {
                    await applicationStore.saveBusinessSettings({
                        storeHours,
                        softRules: candidate,
                        minimumScheduledMinutesPerDay,
                        maximumScheduledMinutesPerDay,
                        breakPolicy,
                    });
                    softRules = structuredClone(candidate);
                    softRulesBaseline = formValueSignature(form);
                    if (feedback) feedback.textContent = "Soft Rules saved.";
                } catch (error) {
                    if (feedback) feedback.textContent = persistenceMessage(error, "Soft Rules could not be saved.");
                } finally {
                    if (submit) submit.disabled = false;
                }
            },
        );

        const refreshAutomationValidation = (clearValidFeedback = true): boolean => {
            if (!automationForm) return false;
            const data = new FormData(automationForm);
            const candidateMinimum = Number(data.get("minimumScheduledMinutesPerDay"));
            const candidateMaximum = Number(data.get("maximumScheduledMinutesPerDay"));
            const conflictingEmployees = canonical.employees.filter((employee) =>
                employee.maximumScheduledMinutesPerDay !== undefined &&
                !isValidEmployeeMaximumScheduledMinutesPerDay(
                    employee.maximumScheduledMinutesPerDay,
                    candidateMinimum,
                    candidateMaximum,
                ));
            const validPolicy = isValidBusinessSchedulingPolicy(candidateMinimum, candidateMaximum);
            const valid = validPolicy && conflictingEmployees.length === 0;
            const feedback = automationForm.querySelector<HTMLElement>(".settings-feedback");
            const submit = automationForm.querySelector<HTMLButtonElement>('button[type="submit"]');
            if (submit) submit.disabled = !valid;
            if (feedback && (!valid || clearValidFeedback)) {
                feedback.textContent = valid
                    ? ""
                    : candidateMinimum > candidateMaximum
                        ? "Minimum hours per day cannot exceed maximum hours per day."
                        : !validPolicy
                            ? "Choose daily boundaries from 30 minutes to 8 hours in 30-minute steps."
                            : `Update the Employee maximum for ${conflictingEmployees
                                .map(({ firstName, lastName }) => `${firstName} ${lastName}`).join(", ")} first.`;
            }
            return valid;
        };

        automationForm?.addEventListener("change", () => refreshAutomationValidation());

        automationForm?.addEventListener("submit", async (event) => {
            event.preventDefault();
            const form = event.currentTarget as HTMLFormElement;
            const data = new FormData(form);
            const candidateMinimum = Number(data.get("minimumScheduledMinutesPerDay"));
            const candidateMaximum = Number(data.get("maximumScheduledMinutesPerDay"));
            const feedback = form.querySelector<HTMLElement>(".settings-feedback");
            const conflictingEmployees = canonical.employees.filter((employee) =>
                employee.maximumScheduledMinutesPerDay !== undefined &&
                !isValidEmployeeMaximumScheduledMinutesPerDay(
                    employee.maximumScheduledMinutesPerDay,
                    candidateMinimum,
                    candidateMaximum,
                ));
            if (!isValidBusinessSchedulingPolicy(candidateMinimum, candidateMaximum) ||
                conflictingEmployees.length > 0) {
                refreshAutomationValidation(false);
                return;
            }
            const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
            if (submit) submit.disabled = true;
            if (feedback) feedback.textContent = "Saving Daily Boundaries…";
            try {
                await applicationStore.saveBusinessSettings({
                    storeHours,
                    softRules,
                    minimumScheduledMinutesPerDay: candidateMinimum,
                    maximumScheduledMinutesPerDay: candidateMaximum,
                    breakPolicy,
                });
                minimumScheduledMinutesPerDay = candidateMinimum;
                maximumScheduledMinutesPerDay = candidateMaximum;
                automationBaseline = formValueSignature(form);
                if (feedback) feedback.textContent = "Daily Boundaries saved.";
            } catch (error) {
                if (feedback) feedback.textContent = persistenceMessage(
                    error, "Daily Boundaries could not be saved.",
                );
            } finally {
                if (submit) submit.disabled = false;
            }
        });

        const refreshBreakPolicyPreview = (): void => {
            if (!breakPolicyForm) return;
            const preview = breakPolicyForm.querySelector<HTMLElement>("[data-break-policy-preview]");
            const candidate = readBreakPolicy(breakPolicyForm);
            if (!preview) return;
            if (!candidate) {
                preview.innerHTML = `<div class="break-preview-error">Choose a valid break policy to see the calculation preview.</div>`;
                return;
            }
            preview.innerHTML = breakPolicyPreviewMarkup(candidate);
        };

        const refreshBreakPolicyControls = (): void => {
            if (!breakPolicyForm) return;
            const rows = [...breakPolicyForm.querySelectorAll<HTMLElement>("[data-break-rule]")];
            const thresholds = rows.map((row) => Number(
                row.querySelector<HTMLSelectElement>('[name="minimumShiftMinutes"]')?.value,
            ));

            rows.forEach((row, index) => {
                const thresholdSelect = row.querySelector<HTMLSelectElement>('[name="minimumShiftMinutes"]');
                const breakSelect = row.querySelector<HTMLSelectElement>('[name="breakMinutes"]');
                if (!thresholdSelect || !breakSelect) return;
                const threshold = Number(thresholdSelect.value);
                const breakMinutes = Number(breakSelect.value);
                const assignedElsewhere = new Set(thresholds.filter((_, otherIndex) => otherIndex !== index));
                thresholdSelect.innerHTML = thresholdOptionMarkup(threshold, assignedElsewhere);
                breakSelect.innerHTML = durationOptionMarkup(
                    standardBreakDurationOptions(threshold), breakMinutes,
                );

                const invalidBreak = Number.isInteger(threshold) && Number.isInteger(breakMinutes) &&
                    breakMinutes >= threshold;
                breakSelect.setAttribute("aria-invalid", String(invalidBreak));
                const error = row.querySelector<HTMLElement>("[data-break-duration-error]");
                if (error) error.hidden = !invalidBreak;
                const remove = row.querySelector<HTMLButtonElement>("[data-remove-break-rule]");
                if (remove) remove.setAttribute(
                    "aria-label", `Remove break rule for ${formatSettingsDuration(threshold)}`,
                );
            });

            const assignedStandardThresholds = new Set(thresholds.filter((value) =>
                standardShiftDurationOptions().includes(value),
            ));
            const add = breakPolicyForm.querySelector<HTMLButtonElement>("[data-add-break-rule]");
            const limit = breakPolicyForm.querySelector<HTMLElement>("[data-break-rule-limit]");
            const noStandardThresholdAvailable = firstUnusedStandardThreshold(assignedStandardThresholds) === null;
            if (add) add.disabled = noStandardThresholdAvailable;
            if (limit) limit.hidden = !noStandardThresholdAvailable;

            const submit = breakPolicyForm.querySelector<HTMLButtonElement>('button[type="submit"]');
            if (submit) submit.disabled = readBreakPolicy(breakPolicyForm) === null;
            refreshBreakPolicyPreview();
        };

        breakPolicyForm?.addEventListener("change", refreshBreakPolicyControls);
        breakPolicyForm?.querySelector("[data-add-break-rule]")?.addEventListener("click", () => {
            const rules = breakPolicyForm.querySelector<HTMLElement>("[data-break-policy-rules]");
            if (!rules) return;
            const assigned = new Set([...rules.querySelectorAll<HTMLSelectElement>('[name="minimumShiftMinutes"]')]
                .map((select) => Number(select.value)));
            const minimumShiftMinutes = firstUnusedStandardThreshold(assigned);
            if (minimumShiftMinutes === null) return;
            rules.insertAdjacentHTML("beforeend", breakPolicyRuleRows([{
                minimumShiftMinutes,
                breakMinutes: 15,
            }]));
            refreshBreakPolicyControls();
        });
        breakPolicyForm?.addEventListener("click", (event) => {
            const target = event.target as HTMLElement;
            const remove = target.closest<HTMLButtonElement>("[data-remove-break-rule]");
            if (!remove) return;
            remove.closest("[data-break-rule]")?.remove();
            refreshBreakPolicyControls();
        });
        breakPolicyForm?.addEventListener("submit", async (event) => {
            event.preventDefault();
            const candidate = readBreakPolicy(breakPolicyForm);
            const feedback = breakPolicyForm.querySelector<HTMLElement>(".settings-feedback");
            if (!candidate) {
                if (feedback) feedback.textContent = "Check that thresholds are unique whole minutes from 1 to 480 and every break is shorter than its threshold.";
                return;
            }
            const submit = breakPolicyForm.querySelector<HTMLButtonElement>('button[type="submit"]');
            if (submit) submit.disabled = true;
            if (feedback) feedback.textContent = "Saving Break Policy…";
            try {
                await applicationStore.saveBusinessSettings({
                    storeHours,
                    softRules,
                    minimumScheduledMinutesPerDay,
                    maximumScheduledMinutesPerDay,
                    breakPolicy: candidate,
                });
                breakPolicy = cloneBreakPolicy(candidate);
                breakPolicyBaseline = breakPolicyFormSignature(breakPolicyForm);
                if (feedback) feedback.textContent = "Break Policy saved.";
            } catch (error) {
                if (feedback) feedback.textContent = persistenceMessage(error, "Break Policy could not be saved.");
            } finally {
                if (submit) submit.disabled = false;
            }
        });
        refreshAutomationValidation(false);
        refreshBreakPolicyControls();
    }

    render();

    const hasUnsavedChanges = (): boolean =>
        formValueSignature(container.querySelector<HTMLFormElement>("#store-hours-form")) !== storeHoursBaseline ||
        formValueSignature(container.querySelector<HTMLFormElement>("#soft-rules-form")) !== softRulesBaseline ||
        formValueSignature(container.querySelector<HTMLFormElement>("#automation-settings-form")) !== automationBaseline ||
        breakPolicyFormSignature(container.querySelector<HTMLFormElement>("#break-policy-form")) !== breakPolicyBaseline;

    return {
        hasUnsavedChanges,
        confirmLeave: (trigger) => hasUnsavedChanges()
            ? confirmDiscardUnsavedChanges("Settings", trigger)
            : Promise.resolve(true),
    };
}

function breakPolicyRuleRows(rules: readonly BreakPolicyRule[]): string {
    return sortBreakPolicyRules(rules).map((rule) => `
        <div class="break-policy-rule" data-break-rule>
            <label>
                <span>Shift duration (at least)</span>
                <select class="duration-select" name="minimumShiftMinutes" required>
                    ${thresholdOptionMarkup(rule.minimumShiftMinutes, new Set())}
                </select>
            </label>
            <label>
                <span>Break duration</span>
                <select class="duration-select" name="breakMinutes" required>
                    ${durationOptionMarkup(
                        standardBreakDurationOptions(rule.minimumShiftMinutes),
                        rule.breakMinutes,
                    )}
                </select>
                <small class="break-policy-rule-error" data-break-duration-error hidden>Break duration must be shorter than the qualifying shift duration.</small>
            </label>
            <button class="secondary-button danger-button" type="button" data-remove-break-rule
                aria-label="Remove break rule for ${escapeHtml(formatSettingsDuration(rule.minimumShiftMinutes))}">Remove</button>
        </div>
    `).join("");
}

export function standardShiftDurationOptions(
    currentValue?: number,
    includeZero = false,
): number[] {
    const values = Array.from(
        { length: MAXIMUM_STANDARD_SHIFT_MINUTES / BREAK_POLICY_STANDARD_SHIFT_INCREMENT_MINUTES },
        (_, index) => (index + 1) * BREAK_POLICY_STANDARD_SHIFT_INCREMENT_MINUTES,
    );
    if (includeZero) values.unshift(0);
    if (currentValue !== undefined && Number.isInteger(currentValue) && currentValue >= (includeZero ? 0 : 1) &&
        currentValue <= MAXIMUM_STANDARD_SHIFT_MINUTES && !values.includes(currentValue)) {
        values.push(currentValue);
    }
    return values.sort((left, right) => left - right);
}

export function standardBreakDurationOptions(threshold: number): number[] {
    if (!Number.isInteger(threshold) || threshold <= 0) return [];
    return SUPPORTED_BREAK_DURATIONS_MINUTES.filter((minutes) => minutes < threshold);
}

export function firstUnusedStandardThreshold(assigned: ReadonlySet<number>): number | null {
    return standardShiftDurationOptions().find((minutes) => !assigned.has(minutes)) ?? null;
}

export function formatSettingsDuration(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    if (hours === 0) return `${remainder} minute${remainder === 1 ? "" : "s"}`;
    const hoursLabel = `${hours} hour${hours === 1 ? "" : "s"}`;
    return remainder === 0 ? hoursLabel : `${hoursLabel} ${remainder} min`;
}

function durationOptionMarkup(values: readonly number[], selected: number): string {
    const selectionRequired = !values.includes(selected);
    return `${selectionRequired ? `<option value="" selected disabled>Choose break duration</option>` : ""}${
        values.map((minutes) => `<option value="${minutes}" ${minutes === selected ? "selected" : ""}>${
            escapeHtml(formatSettingsDuration(minutes))
        }</option>`).join("")}`;
}

function thresholdOptionMarkup(selected: number, assignedElsewhere: ReadonlySet<number>): string {
    return standardShiftDurationOptions(selected).map((minutes) =>
        `<option value="${minutes}" ${minutes === selected ? "selected" : ""} ${
            minutes !== selected && assignedElsewhere.has(minutes) ? "disabled" : ""
        }>${escapeHtml(formatSettingsDuration(minutes))}</option>`,
    ).join("");
}

function readBreakPolicy(form: HTMLFormElement): BreakPolicy | null {
    const input = readBreakPolicyFormInput(form);
    return parseBreakPolicyInput(input.contractualContributionMode, input.rules);
}

interface BreakPolicySettingsInput {
    readonly contractualContributionMode: string | undefined;
    readonly rules: ReadonlyArray<{
        readonly minimumShiftMinutes: string | undefined;
        readonly breakMinutes: string | undefined;
    }>;
}

function readBreakPolicyFormInput(form: HTMLFormElement): BreakPolicySettingsInput {
    const data = new FormData(form);
    return {
        contractualContributionMode: typeof data.get("contractualContributionMode") === "string"
            ? String(data.get("contractualContributionMode"))
            : undefined,
        rules: [...form.querySelectorAll<HTMLElement>("[data-break-rule]")].map((row) => ({
            minimumShiftMinutes: row.querySelector<HTMLSelectElement>('[name="minimumShiftMinutes"]')?.value,
            breakMinutes: row.querySelector<HTMLSelectElement>('[name="breakMinutes"]')?.value,
        })),
    };
}

function breakPolicyFormSignature(form: HTMLFormElement | null): string {
    return form ? breakPolicySettingsSignature(readBreakPolicyFormInput(form)) : "";
}

export function breakPolicySettingsSignature(input: BreakPolicySettingsInput): string {
    return JSON.stringify({
        contractualContributionMode: input.contractualContributionMode,
        rules: input.rules,
    });
}

export function parseBreakPolicyInput(
    contractualContributionMode: string | undefined,
    rules: ReadonlyArray<{
        readonly minimumShiftMinutes: string | undefined;
        readonly breakMinutes: string | undefined;
    }>,
): BreakPolicy | null {
    const parsedRules: BreakPolicyRule[] = [];
    for (const rule of rules) {
        const minimumShiftMinutes = parseRequiredInteger(rule.minimumShiftMinutes);
        const breakMinutes = parseRequiredInteger(rule.breakMinutes);
        if (minimumShiftMinutes === null || breakMinutes === null) return null;
        parsedRules.push({ minimumShiftMinutes, breakMinutes });
    }
    const candidate: BreakPolicy = {
        contractualContributionMode: contractualContributionMode as BreakPolicy["contractualContributionMode"],
        rules: parsedRules,
    };
    return isValidBreakPolicy(candidate)
        ? { ...candidate, rules: sortBreakPolicyRules(candidate.rules) }
        : null;
}

function parseRequiredInteger(value: string | undefined): number | null {
    if (value === undefined || value.trim() === "") return null;
    const parsed = Number(value);
    return Number.isInteger(parsed) ? parsed : null;
}

export function getBreakPolicyPreviewRows(
    policy: BreakPolicy,
): Array<ReturnType<typeof calculateShiftDurations>> {
    return sortBreakPolicyRules(policy.rules).map((rule) =>
        calculateShiftDurations(rule.minimumShiftMinutes, policy));
}

function breakPolicyPreviewMarkup(policy: BreakPolicy): string {
    const rows = getBreakPolicyPreviewRows(policy);
    if (rows.length === 0) {
        return `<p class="break-preview-empty">No break rules are configured. Scheduled and working hours are the same.</p>`;
    }
    return `
        <div class="break-preview-table-wrap">
            <table class="break-preview-table">
                <thead><tr>
                    <th scope="col">Scheduled</th>
                    <th scope="col">Break</th>
                    <th scope="col">Working</th>
                    <th scope="col">Contractual</th>
                </tr></thead>
                <tbody>${rows.map((result) => `
                    <tr>
                        <td>${formatMinutes(result.scheduledDurationMinutes)}</td>
                        <td>${formatMinutes(result.allocatedBreakMinutes)}</td>
                        <td>${formatMinutes(result.plannedWorkingMinutes)}</td>
                        <td>${formatMinutes(result.contractualContributionMinutes)}</td>
                    </tr>
                `).join("")}</tbody>
            </table>
        </div>
    `;
}

function formatDuration(minutes: number): string {
    return formatSettingsDuration(minutes);
}

function persistenceMessage(error: unknown, fallback: string): string {
    return error instanceof Error ? error.message : fallback;
}
