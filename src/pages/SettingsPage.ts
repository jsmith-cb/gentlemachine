import {
    cloneStoreHours,
    isValidStoreHours,
} from "../services/storeHoursService";

import type { StoreHours, StoreOperatingDay, Weekday } from "../types/planning";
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
    let storeHoursBaseline = "";
    let softRulesBaseline = "";
    let automationBaseline = "";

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
            </section>
        `;

        const form = container.querySelector<HTMLFormElement>("#store-hours-form");
        const softRulesForm = container.querySelector<HTMLFormElement>("#soft-rules-form");
        const automationForm = container.querySelector<HTMLFormElement>("#automation-settings-form");
        if (!storeHoursBaseline) storeHoursBaseline = formValueSignature(form);
        if (!softRulesBaseline) softRulesBaseline = formValueSignature(softRulesForm);
        if (!automationBaseline) automationBaseline = formValueSignature(automationForm);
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
    }

    render();

    const hasUnsavedChanges = (): boolean =>
        formValueSignature(container.querySelector<HTMLFormElement>("#store-hours-form")) !== storeHoursBaseline ||
        formValueSignature(container.querySelector<HTMLFormElement>("#soft-rules-form")) !== softRulesBaseline ||
        formValueSignature(container.querySelector<HTMLFormElement>("#automation-settings-form")) !== automationBaseline;

    return {
        hasUnsavedChanges,
        confirmLeave: (trigger) => hasUnsavedChanges()
            ? confirmDiscardUnsavedChanges("Settings", trigger)
            : Promise.resolve(true),
    };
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
