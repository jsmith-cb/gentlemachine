import {
    cloneStoreHours,
    isValidStoreHours,
} from "../services/storeHoursService";

import type {
    BreakPolicy,
    BreakPolicyRule,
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
    sortBreakPolicyRules,
} from "../services/breakPolicyService";
import { MAXIMUM_STANDARD_SHIFT_MINUTES } from "../services/shiftDurationPolicy";

const BREAK_POLICY_STANDARD_SHIFT_INCREMENT_MINUTES = 30;
const BREAK_POLICY_STANDARD_BREAK_INCREMENT_MINUTES = 5;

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
    let storeHoursBaseline = "";
    let softRulesBaseline = "";
    let automationBaseline = "";
    let breakPolicyBaseline = "";

    function render(): void {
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

                    <div class="break-policy-preview">
                        <div class="break-preview-heading">
                            <div>
                                <h4>Calculation preview</h4>
                                <p>Test your current break policy.</p>
                            </div>
                            <label>Shift duration
                                <select class="duration-select" data-preview-duration>
                                    ${durationOptionMarkup(standardShiftDurationOptions(480, true), 480)}
                                </select>
                            </label>
                        </div>
                        <dl data-break-policy-preview></dl>
                    </div>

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
            const duration = parsePreviewDuration(
                breakPolicyForm.querySelector<HTMLSelectElement>("[data-preview-duration]")?.value,
            );
            if (!preview) return;
            if (!candidate || duration === null) {
                preview.innerHTML = `<div class="break-preview-error">Choose a valid break policy to see the calculation preview.</div>`;
                return;
            }
            const result = calculateShiftDurations(duration, candidate);
            preview.innerHTML = previewMeasurements(result);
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
                    standardBreakDurationOptions(threshold, breakMinutes), breakMinutes,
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
                breakMinutes: 0,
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
                        standardBreakDurationOptions(rule.minimumShiftMinutes, rule.breakMinutes),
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

export function standardBreakDurationOptions(threshold: number, currentValue?: number): number[] {
    const values: number[] = [];
    if (Number.isInteger(threshold) && threshold > 0) {
        for (let minutes = 0; minutes < threshold; minutes += BREAK_POLICY_STANDARD_BREAK_INCREMENT_MINUTES) {
            values.push(minutes);
        }
    }
    if (currentValue !== undefined && Number.isInteger(currentValue) && currentValue >= 0 &&
        currentValue < MAXIMUM_STANDARD_SHIFT_MINUTES && !values.includes(currentValue)) {
        values.push(currentValue);
    }
    return values.sort((left, right) => left - right);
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
    return values.map((minutes) => `<option value="${minutes}" ${minutes === selected ? "selected" : ""}>${
        escapeHtml(formatSettingsDuration(minutes))
    }</option>`).join("");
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
    readonly previewDuration?: string;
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
        previewDuration: form.querySelector<HTMLSelectElement>("[data-preview-duration]")?.value,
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

export function parsePreviewDuration(value: string | undefined): number | null {
    const parsed = parseRequiredInteger(value);
    return parsed !== null && parsed >= 0 && parsed <= 480 ? parsed : null;
}

function parseRequiredInteger(value: string | undefined): number | null {
    if (value === undefined || value.trim() === "") return null;
    const parsed = Number(value);
    return Number.isInteger(parsed) ? parsed : null;
}

function previewMeasurements(result: ReturnType<typeof calculateShiftDurations>): string {
    const values: Array<[string, number]> = [
        ["Scheduled duration", result.scheduledDurationMinutes],
        ["Allocated break", result.allocatedBreakMinutes],
        ["Planned working duration", result.plannedWorkingMinutes],
        ["Contractual contribution", result.contractualContributionMinutes],
    ];
    return values.map(([label, minutes]) => `
        <div><dt>${label}</dt><dd>${formatDuration(minutes)}</dd></div>
    `).join("");
}

function formatDuration(minutes: number): string {
    return formatSettingsDuration(minutes);
}

function persistenceMessage(error: unknown, fallback: string): string {
    return error instanceof Error ? error.message : fallback;
}
