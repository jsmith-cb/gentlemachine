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
    isValidMinimumAutomatedShiftMinutes,
    MAXIMUM_AUTOMATED_SHIFT_MINUTES,
    MINIMUM_AUTOMATED_SHIFT_MINUTES,
    AUTOMATED_SHIFT_INCREMENT_MINUTES,
} from "../services/automationSettingsService";
import {
    calculateShiftDurations,
    cloneBreakPolicy,
    isValidBreakPolicy,
    sortBreakPolicyRules,
} from "../services/breakPolicyService";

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
    let minimumAutomatedShiftMinutes = canonical.settings.minimumAutomatedShiftMinutes;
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
                            <h3>Scheduling Automation</h3>
                            <p>Control the shifts Crew may create or recommend automatically.</p>
                        </div>
                    </div>
                    <label class="soft-rule-option">
                        <span>
                            <strong>Minimum automated shift duration</strong>
                            <small>This applies to generated and automatically recommended shifts. Managers may still enter shorter shifts manually.</small>
                        </span>
                        <select class="automation-duration-select" name="minimumAutomatedShiftMinutes" required>
                            ${Array.from(
                                { length: (MAXIMUM_AUTOMATED_SHIFT_MINUTES - MINIMUM_AUTOMATED_SHIFT_MINUTES) /
                                    AUTOMATED_SHIFT_INCREMENT_MINUTES + 1 },
                                (_, index) => MINIMUM_AUTOMATED_SHIFT_MINUTES +
                                    index * AUTOMATED_SHIFT_INCREMENT_MINUTES,
                            ).map((minutes) => `<option value="${minutes}" ${minutes === minimumAutomatedShiftMinutes ? "selected" : ""}>${formatDuration(minutes)}</option>`).join("")}
                        </select>
                    </label>
                    <div class="settings-actions">
                        <p class="settings-feedback" role="status"></p>
                        <button class="primary-button" type="submit">Save Scheduling Automation</button>
                    </div>
                </form>

                <form class="store-hours-settings break-policy-settings" id="break-policy-form">
                    <div class="settings-section-heading">
                        <div>
                            <h3>Break policy</h3>
                            <p>Define inferred break allocation and how scheduled time contributes to contractual hours.</p>
                        </div>
                    </div>

                    <fieldset class="break-policy-mode">
                        <legend>Contractual hours</legend>
                        <label>
                            <input type="radio" name="contractualContributionMode" value="include-breaks"
                                ${breakPolicy.contractualContributionMode === "include-breaks" ? "checked" : ""}>
                            <span><strong>Include breaks</strong><small>Count the complete scheduled shift toward contractual hours.</small></span>
                        </label>
                        <label>
                            <input type="radio" name="contractualContributionMode" value="exclude-breaks"
                                ${breakPolicy.contractualContributionMode === "exclude-breaks" ? "checked" : ""}>
                            <span><strong>Exclude breaks</strong><small>Subtract the allocated break from contractual contribution.</small></span>
                        </label>
                    </fieldset>

                    <div class="break-policy-rules-heading">
                        <div>
                            <h4>Break duration rules</h4>
                            <p>The greatest qualifying threshold applies. Rules are not cumulative.</p>
                        </div>
                        <button class="secondary-button" type="button" data-add-break-rule>Add rule</button>
                    </div>
                    <div class="break-policy-rules" data-break-policy-rules>
                        ${breakPolicyRuleRows(breakPolicy.rules)}
                    </div>

                    <div class="break-policy-preview">
                        <div class="break-preview-heading">
                            <div>
                                <h4>Calculation preview</h4>
                                <p>Preview the current unsaved policy before saving.</p>
                            </div>
                            <label>Shift duration
                                <input type="number" data-preview-duration min="0" max="480" step="1" value="480">
                                <span>minutes</span>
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
        if (!breakPolicyBaseline) breakPolicyBaseline = formValueSignature(breakPolicyForm);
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
                    minimumAutomatedShiftMinutes,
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
                        minimumAutomatedShiftMinutes,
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

        automationForm?.addEventListener("submit", async (event) => {
            event.preventDefault();
            const form = event.currentTarget as HTMLFormElement;
            const candidate = Number(new FormData(form).get("minimumAutomatedShiftMinutes"));
            const feedback = form.querySelector<HTMLElement>(".settings-feedback");
            if (!isValidMinimumAutomatedShiftMinutes(candidate)) {
                if (feedback) feedback.textContent = "Choose a duration from 30 minutes to 8 hours in 30-minute steps.";
                return;
            }
            const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
            if (submit) submit.disabled = true;
            if (feedback) feedback.textContent = "Saving Scheduling Automation…";
            try {
                await applicationStore.saveBusinessSettings({
                    storeHours,
                    softRules,
                    minimumAutomatedShiftMinutes: candidate,
                    breakPolicy,
                });
                minimumAutomatedShiftMinutes = candidate;
                automationBaseline = formValueSignature(form);
                if (feedback) feedback.textContent = "Scheduling Automation saved.";
            } catch (error) {
                if (feedback) feedback.textContent = persistenceMessage(
                    error, "Scheduling Automation could not be saved.",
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
                breakPolicyForm.querySelector<HTMLInputElement>("[data-preview-duration]")?.value,
            );
            if (!preview) return;
            if (!candidate || duration === null) {
                preview.innerHTML = `<div class="break-preview-error">Enter a valid policy and a shift duration from 0 to 480 minutes.</div>`;
                return;
            }
            const result = calculateShiftDurations(duration, candidate);
            preview.innerHTML = previewMeasurements(result);
        };

        breakPolicyForm?.addEventListener("input", refreshBreakPolicyPreview);
        breakPolicyForm?.addEventListener("change", refreshBreakPolicyPreview);
        breakPolicyForm?.querySelector("[data-add-break-rule]")?.addEventListener("click", () => {
            const rules = breakPolicyForm.querySelector<HTMLElement>("[data-break-policy-rules]");
            if (!rules) return;
            rules.insertAdjacentHTML("beforeend", breakPolicyRuleRows([{
                minimumShiftMinutes: 60,
                breakMinutes: 0,
            }]));
            refreshBreakPolicyPreview();
        });
        breakPolicyForm?.addEventListener("click", (event) => {
            const target = event.target as HTMLElement;
            const remove = target.closest<HTMLButtonElement>("[data-remove-break-rule]");
            if (!remove) return;
            remove.closest("[data-break-rule]")?.remove();
            refreshBreakPolicyPreview();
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
                    minimumAutomatedShiftMinutes,
                    breakPolicy: candidate,
                });
                breakPolicy = cloneBreakPolicy(candidate);
                breakPolicyBaseline = formValueSignature(breakPolicyForm);
                if (feedback) feedback.textContent = "Break Policy saved.";
            } catch (error) {
                if (feedback) feedback.textContent = persistenceMessage(error, "Break Policy could not be saved.");
            } finally {
                if (submit) submit.disabled = false;
            }
        });
        refreshBreakPolicyPreview();
    }

    render();

    const hasUnsavedChanges = (): boolean =>
        formValueSignature(container.querySelector<HTMLFormElement>("#store-hours-form")) !== storeHoursBaseline ||
        formValueSignature(container.querySelector<HTMLFormElement>("#soft-rules-form")) !== softRulesBaseline ||
        formValueSignature(container.querySelector<HTMLFormElement>("#automation-settings-form")) !== automationBaseline ||
        formValueSignature(container.querySelector<HTMLFormElement>("#break-policy-form")) !== breakPolicyBaseline;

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
                <span>Minimum shift</span>
                <span class="duration-input"><input type="number" name="minimumShiftMinutes" min="1" max="480"
                    step="1" value="${rule.minimumShiftMinutes}" required><small>minutes</small></span>
            </label>
            <label>
                <span>Allocated break</span>
                <span class="duration-input"><input type="number" name="breakMinutes" min="0" max="479"
                    step="1" value="${rule.breakMinutes}" required><small>minutes</small></span>
            </label>
            <button class="secondary-button danger-button" type="button" data-remove-break-rule>Remove</button>
        </div>
    `).join("");
}

function readBreakPolicy(form: HTMLFormElement): BreakPolicy | null {
    const data = new FormData(form);
    return parseBreakPolicyInput(
        typeof data.get("contractualContributionMode") === "string"
            ? String(data.get("contractualContributionMode"))
            : undefined,
        [...form.querySelectorAll<HTMLElement>("[data-break-rule]")].map((row) => ({
            minimumShiftMinutes: row.querySelector<HTMLInputElement>('[name="minimumShiftMinutes"]')?.value,
            breakMinutes: row.querySelector<HTMLInputElement>('[name="breakMinutes"]')?.value,
        })),
    );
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
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    if (hours === 0) return `${remainder} minutes`;
    return remainder === 0 ? `${hours} hour${hours === 1 ? "" : "s"}` : `${hours}h ${remainder}m`;
}

function persistenceMessage(error: unknown, fallback: string): string {
    return error instanceof Error ? error.message : fallback;
}
