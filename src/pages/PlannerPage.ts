import { getEmployeeWeekSummaries } from "../services/hoursService";

import {
    validatePlannerState,
} from "../services/validationService";

import {
    createInitialPlannerState,
} from "../state/plannerState";

import type {
    EmployeeWeekSummary,
    PlannerState,
    ValidationIssue,
} from "../types/planning";
import { attachDayPlanningModal } from "./DayPlanningModal";
import { applyDayPlanningChanges } from "../services/dayPlanningService";
import { generateShifts } from "../services/generationService";
import { evaluateSoftRules } from "../services/softRulesService";

import {
    renderPlannerCalendar,
} from "./PlannerCalendar";

import type {
    CalendarSelection,
    DuplicateDestination,
    PlannerEditorMode,
} from "./PlannerCalendar";


import {
    renderPlannerWeeklyOverview,
} from "./PlannerWeeklyOverview";
import type { CrewApplicationStore } from "../state/CrewApplicationStore";
import { duplicateDayToDates,duplicateShiftToDate,duplicateWeekToWeek } from "../services/scheduleBuilderService";
import { minutesToTime,timeToMinutes } from "../services/hoursService";

const MONTH_NAMES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
] as const;

const PLANNER_TABS = [
    { id: "calendar", label: "Day / Week" },
    { id: "weekly", label: "Employee" },
] as const;

type PlannerTab = typeof PLANNER_TABS[number]["id"];

export type DraftGenerationOutcome = "blocked" | "no-result" | "generated";

export function selectedPlanningPeriodKey(state: PlannerState): string {
    return `${state.selectedYear}-${String(state.selectedMonth).padStart(2, "0")}`;
}

export function planningPeriodHasShifts(state: PlannerState): boolean {
    const prefix = `${selectedPlanningPeriodKey(state)}-`;
    return state.shifts.some(({ date }) => date.startsWith(prefix));
}

export function generateDraftForEmptyPlanningPeriod(state: PlannerState): {
    state: PlannerState;
    outcome: DraftGenerationOutcome;
} {
    if (planningPeriodHasShifts(state)) {
        return { state, outcome: "blocked" };
    }

    const { shifts } = generateShifts(
        state.employees,
        state.vacations,
        state.storeHours,
        state.selectedYear,
        state.selectedMonth,
        state.shifts,
        state.softRules,
        state.sicknesses,
    );

    if (shifts.length === 0) {
        return { state, outcome: "no-result" };
    }

    return {
        state: { ...state, shifts: [...state.shifts, ...shifts] },
        outcome: "generated",
    };
}

export function renderPlannerPage(
    container: HTMLElement,
    applicationStore: CrewApplicationStore,
): void {
    const canonical = applicationStore.getReadyData();

    let state = createInitialPlannerState(
        [...canonical.shifts], [...canonical.employees], [...canonical.vacations],
        canonical.settings.storeHours, canonical.settings.softRules,
        [...canonical.sicknesses],
    );

    let editorMode:
        | PlannerEditorMode
        | null = null;

    let activeTab: PlannerTab = "calendar";
    let assistantOpen = false;
    let assistantPosition: { x: number; y: number } | null = null;
    let assistantFilter = "all";
    let assistantScrollTop = 0;
    let generationFeedback: { period: string; message: string } | null = null;
    let confirmedShifts = [...state.shifts];
    let builderDirty = false;
    let calendarSelection: CalendarSelection = null;
    let duplicateDestination: DuplicateDestination = null;
    let focusedEmployeeWeek: { employeeId: string; weekStart: string } | null = null;
    let selectedWeekStart: string | null = null;

    function render(): void {
        const weekSummaries =
            getEmployeeWeekSummaries(
                state,
            );

        const scheduleIssues: ValidationIssue[] = [
            ...validatePlannerState(state),
            ...evaluateSoftRules(state).map((guidance) => ({
                severity: "warning" as const,
                category: "soft-rule" as const,
                employeeId: guidance.employeeId,
                message: guidance.message,
            })),
        ];

        container.innerHTML = `
            <section class="planner">
                <div class="planner-intro">
                    <div>
                        <p class="section-label">
                            Schedule
                        </p>

                        <h2>
                            ${MONTH_NAMES[state.selectedMonth - 1]}
                            ${state.selectedYear}
                        </h2>
                    </div>

                    <div class="month-navigation">
                        <button
                            class="month-button"
                            data-action="previous-month"
                            type="button"
                            aria-label="Previous month"
                        >
                            ←
                        </button>

                        <button
                            class="month-button month-button--today"
                            data-action="today"
                            type="button"
                        >
                            Today
                        </button>

                        <button
                            class="month-button"
                            data-action="next-month"
                            type="button"
                            aria-label="Next month"
                        >
                            →
                        </button>
                    </div>
                </div>

                <div
                    class="planner-tabs"
                    role="tablist"
                    aria-label="Planner views"
                >
                    ${PLANNER_TABS.map((tab) => `
                        <button
                            id="planner-tab-${tab.id}"
                            class="planner-tab${activeTab === tab.id ? " planner-tab--active" : ""}"
                            data-planner-tab="${tab.id}"
                            type="button"
                            role="tab"
                            aria-selected="${activeTab === tab.id}"
                            aria-controls="planner-tabpanel"
                            tabindex="${activeTab === tab.id ? "0" : "-1"}"
                        >
                            ${tab.label}
                        </button>
                    `).join("")}
                </div>

                <div
                    id="planner-tabpanel"
                    class="planner-tabpanel"
                    role="tabpanel"
                    aria-labelledby="planner-tab-${activeTab}"
                >
                    ${renderActiveTab(
                        activeTab,
                        state,
                        editorMode,
                        scheduleIssues,
                        weekSummaries,
                        assistantOpen,
                        generationFeedback?.period === selectedPlanningPeriodKey(state)
                            ? generationFeedback.message
                            : null,
                        calendarSelection,
                        duplicateDestination,
                        focusedEmployeeWeek,
                        builderDirty,
                        selectedWeekStart,
                    )}
                </div>
            </section>
        `;

        attachNavigationListeners();
        attachTabListeners();
        attachCalendarListeners();
        attachWeeklyWorkspaceListeners();
        attachDayPlannerListeners();
        attachWeeklyCorrectionListeners();
        attachContextualBuilderListeners(scheduleIssues);
        attachValidationFilterListeners();
        attachPlanningAssistantListeners();
        const savedAssistantScrollTop = assistantScrollTop;
        if (assistantFilter !== "all") {
            container.querySelector<HTMLButtonElement>(`[data-validation-filter="${assistantFilter}"]`)?.click();
        }
        const assistantBody = container.querySelector<HTMLElement>(".planning-assistant-body");
        if (assistantBody) assistantBody.scrollTop = savedAssistantScrollTop;
        assistantScrollTop = savedAssistantScrollTop;
    }

    function attachWeeklyCorrectionListeners():void{
        container.querySelectorAll<HTMLButtonElement>("[data-adjust-shift]").forEach(button=>button.addEventListener("click",async()=>{const id=button.dataset.adjustShift;const delta=Number(button.dataset.adjustMinutes);const shift=state.shifts.find(s=>s.id===id);if(!shift)return;const candidate={...shift,end:minutesToTime(timeToMinutes(shift.end)+delta)};const shifts=state.shifts.map(s=>s.id===id?candidate:s);if(validatePlannerState({...state,shifts}).some(i=>i.severity==="error"&&(!i.date||i.date===shift.date)))return;await applicationStore.replaceShifts(shifts);state={...state,shifts};confirmedShifts=[...shifts];render();}));
    }

    function attachContextualBuilderListeners(scheduleIssues:ValidationIssue[]):void{
        const stage=(shifts:typeof state.shifts)=>{state={...state,shifts};builderDirty=true;duplicateDestination=null;render();};const ids=()=>crypto.randomUUID();
        container.querySelectorAll<HTMLButtonElement>("[data-select-shift]").forEach((button)=>button.addEventListener("click",()=>{const id=button.dataset.selectShift;if(id){calendarSelection=calendarSelection?.type==="shift"&&calendarSelection.id===id?null:{type:"shift",id};render();}}));
        container.querySelectorAll<HTMLButtonElement>("[data-select-day]").forEach((button)=>button.addEventListener("click",()=>{const date=button.dataset.selectDay;if(date){calendarSelection=calendarSelection?.type==="day"&&calendarSelection.date===date?null:{type:"day",date};render();}}));
        container.querySelectorAll<HTMLButtonElement>("[data-select-week]").forEach((button)=>button.addEventListener("click",()=>{const weekStart=button.dataset.selectWeek;if(weekStart){calendarSelection=calendarSelection?.type==="week"&&calendarSelection.weekStart===weekStart?null:{type:"week",weekStart};render();}}));
        container.querySelectorAll<HTMLButtonElement>("[data-week-focus]").forEach((button)=>button.addEventListener("click",()=>{const [employeeId,weekStart]=(button.dataset.weekFocus??"").split("|");if(!employeeId||!weekStart)return;focusedEmployeeWeek={employeeId,weekStart};activeTab="weekly";calendarSelection=null;render();}));
        container.querySelector<HTMLButtonElement>("[data-duplicate-shift]")?.addEventListener("click",(event)=>{const shiftId=(event.currentTarget as HTMLButtonElement).dataset.duplicateShift;const source=state.shifts.find(({id})=>id===shiftId);if(source)stage([...state.shifts,{...source,id:ids()}]);});
        container.querySelector<HTMLButtonElement>("[data-copy-shift-next]")?.addEventListener("click",(event)=>{const shiftId=(event.currentTarget as HTMLButtonElement).dataset.copyShiftNext;const source=state.shifts.find(({id})=>id===shiftId);if(source)stage(duplicateShiftToDate(state.shifts,source.id,nextOpenDate(source.date),ids));});
        container.querySelector<HTMLButtonElement>("[data-copy-shift-choose]")?.addEventListener("click",(event)=>{const sourceId=(event.currentTarget as HTMLButtonElement).dataset.copyShiftChoose;if(sourceId){duplicateDestination={type:"shift",sourceId};render();}});
        container.querySelector<HTMLButtonElement>("[data-duplicate-day-next]")?.addEventListener("click",(event)=>{const source=(event.currentTarget as HTMLButtonElement).dataset.duplicateDayNext;if(source)stage(duplicateDayToDates(state.shifts,source,[nextOpenDate(source)],ids));});
        container.querySelector<HTMLButtonElement>("[data-duplicate-day-week]")?.addEventListener("click",(event)=>{const source=(event.currentTarget as HTMLButtonElement).dataset.duplicateDayWeek;if(source)stage(duplicateDayToDates(state.shifts,source,openDatesInWeek(source).filter(date=>date!==source),ids));});
        container.querySelector<HTMLButtonElement>("[data-duplicate-day-month]")?.addEventListener("click",(event)=>{const source=(event.currentTarget as HTMLButtonElement).dataset.duplicateDayMonth;if(source){const weekday=new Date(`${source}T00:00:00`).getDay();stage(duplicateDayToDates(state.shifts,source,openDatesInMonth().filter(date=>date>source&&new Date(`${date}T00:00:00`).getDay()===weekday),ids));}});
        container.querySelector<HTMLButtonElement>("[data-duplicate-day-choose]")?.addEventListener("click",(event)=>{const sourceDate=(event.currentTarget as HTMLButtonElement).dataset.duplicateDayChoose;if(sourceDate){duplicateDestination={type:"day",sourceDate};render();}});
        container.querySelector<HTMLButtonElement>("[data-duplicate-week-next]")?.addEventListener("click",(event)=>{const source=(event.currentTarget as HTMLButtonElement).dataset.duplicateWeekNext;if(source)stage(duplicateWeekToWeek(state.shifts,source,addDays(source,7),ids));});
        container.querySelector<HTMLButtonElement>("[data-duplicate-week-remaining]")?.addEventListener("click",(event)=>{const source=(event.currentTarget as HTMLButtonElement).dataset.duplicateWeekRemaining;if(!source)return;let shifts=state.shifts;for(const target of weekStartsInMonth().filter(week=>week>source))shifts=duplicateWeekToWeek(shifts,source,target,ids);stage(shifts);});
        container.querySelector<HTMLButtonElement>("[data-duplicate-week-choose]")?.addEventListener("click",(event)=>{const sourceWeekStart=(event.currentTarget as HTMLButtonElement).dataset.duplicateWeekChoose;if(sourceWeekStart){duplicateDestination={type:"week",sourceWeekStart};render();}});
        container.querySelectorAll<HTMLButtonElement>("[data-close-duplicate]").forEach(button=>button.addEventListener("click",()=>{duplicateDestination=null;render();}));
        container.querySelector<HTMLFormElement>("[data-duplicate-destination]")?.addEventListener("submit",(event)=>{event.preventDefault();if(!duplicateDestination)return;const data=new FormData(event.currentTarget as HTMLFormElement);if(duplicateDestination.type==="shift")stage(duplicateShiftToDate(state.shifts,duplicateDestination.sourceId,String(data.get("targetDate")),ids));else if(duplicateDestination.type==="day")stage(duplicateDayToDates(state.shifts,duplicateDestination.sourceDate,data.getAll("targetDate").map(String),ids));else stage(duplicateWeekToWeek(state.shifts,duplicateDestination.sourceWeekStart,String(data.get("targetWeek")),ids));});
        container.querySelector("[data-cancel-builder]")?.addEventListener("click",()=>{state={...state,shifts:[...confirmedShifts]};builderDirty=false;render();});
        container.querySelector("[data-save-builder]")?.addEventListener("click",async()=>{if(scheduleIssues.some(i=>i.severity==="error"))return;await applicationStore.replaceShifts(state.shifts);confirmedShifts=[...state.shifts];builderDirty=false;render();});
    }

    function attachWeeklyWorkspaceListeners(): void {
        container.querySelectorAll<HTMLButtonElement>("[data-open-week]").forEach((button) => {
            button.addEventListener("click", () => {
                const weekStart = button.dataset.openWeek;
                if (!weekStart) return;
                selectedWeekStart = weekStart;
                editorMode = null;
                render();
            });
        });
        const dialog = container.querySelector<HTMLDialogElement>("#weekly-workspace-dialog");
        if (!dialog || !selectedWeekStart) return;
        dialog.showModal();
        dialog.querySelector("[data-close-weekly-workspace]")?.addEventListener("click", () => dialog.close());
        dialog.addEventListener("close", () => {
            selectedWeekStart = null;
            editorMode = null;
            render();
        });
        dialog.querySelectorAll<HTMLButtonElement>("[data-open-week-day]").forEach((button) => {
            button.addEventListener("click", () => {
                const date = button.dataset.openWeekDay;
                if (!date) return;
                editorMode = { type: "add", date };
                render();
            });
        });
    }

    function openDatesInMonth():string[]{const prefix=`${state.selectedYear}-${String(state.selectedMonth).padStart(2,"0")}-`;return Array.from({length:new Date(state.selectedYear,state.selectedMonth,0).getDate()},(_,index)=>`${prefix}${String(index+1).padStart(2,"0")}`).filter(date=>state.storeHours.days.some(day=>day.dayOfWeek===new Date(`${date}T00:00:00`).getDay()&&day.isOpen));}
    function weekStartsInMonth():string[]{return [...new Set(openDatesInMonth().map(date=>{const parsed=new Date(`${date}T00:00:00Z`);const offset=(parsed.getUTCDay()+6)%7;return addDays(date,-offset);}))].sort();}
    function openDatesInWeek(date:string):string[]{const parsed=new Date(`${date}T00:00:00Z`);const start=addDays(date,-((parsed.getUTCDay()+6)%7));return Array.from({length:7},(_,index)=>addDays(start,index)).filter(candidate=>openDatesInMonth().includes(candidate));}
    function nextOpenDate(date:string):string{for(let offset=1;offset<=14;offset+=1){const candidate=addDays(date,offset);const weekday=new Date(`${candidate}T00:00:00`).getDay();if(state.storeHours.days.some(day=>day.dayOfWeek===weekday&&day.isOpen))return candidate;}return date;}
    function addDays(date:string,days:number):string{const [year,month,day]=date.split("-").map(Number);return new Date(Date.UTC(year,month-1,day+days)).toISOString().slice(0,10);}

    function attachPlanningAssistantListeners(): void {
        const trigger = container.querySelector<HTMLButtonElement>('[data-action="toggle-planning-assistant"]');
        const panel = container.querySelector<HTMLElement>("#planning-assistant-window");
        const closeButton = container.querySelector<HTMLButtonElement>('[data-action="close-planning-assistant"]');
        const handle = container.querySelector<HTMLElement>("[data-assistant-drag-handle]");
        if (!trigger || !panel || !handle) return;

        const moveTo = attachFloatingWindow(panel, handle, () => assistantPosition,
            (position) => { assistantPosition = position; });

        panel.querySelector<HTMLElement>(".planning-assistant-body")?.addEventListener("scroll", (event) => {
            assistantScrollTop = (event.currentTarget as HTMLElement).scrollTop;
        });

        trigger.addEventListener("click", () => {
            assistantOpen = !assistantOpen;
            panel.hidden = !assistantOpen;
            trigger.setAttribute("aria-expanded", String(assistantOpen));
            if (assistantOpen) {
                if (assistantPosition) moveTo(assistantPosition.x, assistantPosition.y);
                panel.querySelector<HTMLElement>("#planning-assistant-title")?.focus();
            }
        });

        closeButton?.addEventListener("click", () => {
            assistantOpen = false;
            panel.hidden = true;
            trigger.setAttribute("aria-expanded", "false");
            trigger.focus();
        });

        panel.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                event.preventDefault();
                closeButton?.click();
            }
        });

        panel.querySelector<HTMLButtonElement>(
            '[data-action="generate-draft-schedule"]',
        )?.addEventListener("click", async () => {
            // The rendered empty-period state is not authoritative. Guard the
            // current state again before asking the integration to generate.
            if (planningPeriodHasShifts(state)) {
                render();
                return;
            }

            const period = selectedPlanningPeriodKey(state);
            const result = generateDraftForEmptyPlanningPeriod(state);

            if (result.outcome === "no-result") {
                generationFeedback = {
                    period,
                    message: "No shifts could be created. Review team availability, time off, and target hours.",
                };
                assistantOpen = true;
                render();
                return;
            }

            if (result.outcome === "generated") {
                assistantOpen = true;
                try {
                    await applicationStore.replaceShifts(result.state.shifts);
                    state = result.state;
                    generationFeedback = null;
                } catch (error) {
                    generationFeedback = {
                        period,
                        message: persistenceMessage(error, "The generated schedule could not be saved."),
                    };
                }
                render();
            }
        });

    }

    function attachFloatingWindow(
        panel: HTMLElement,
        handle: HTMLElement,
        getPosition: () => { x: number; y: number } | null,
        setPosition: (position: { x: number; y: number }) => void,
    ): (x: number, y: number) => void {
        const moveTo = (x: number, y: number): void => {
            const minY = window.innerWidth <= 1290 ? 72 : 16;
            const maxX = Math.max(16, window.innerWidth - panel.offsetWidth - 16);
            const maxY = Math.max(minY, window.innerHeight - Math.min(panel.offsetHeight, 64));
            const position = {
                x: Math.min(Math.max(16, x), maxX),
                y: Math.min(Math.max(minY, y), maxY),
            };
            setPosition(position);
            panel.style.left = `${position.x}px`;
            panel.style.top = `${position.y}px`;
            panel.style.right = "auto";
        };

        const position = getPosition();
        if (position) moveTo(position.x, position.y);

        let drag: { pointerId: number; pointerX: number; pointerY: number; x: number; y: number } | null = null;
        handle.addEventListener("pointerdown", (event) => {
            if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
            const bounds = panel.getBoundingClientRect();
            drag = { pointerId: event.pointerId, pointerX: event.clientX, pointerY: event.clientY, x: bounds.left, y: bounds.top };
            handle.setPointerCapture(event.pointerId);
            event.preventDefault();
        });
        handle.addEventListener("pointermove", (event) => {
            if (!drag || event.pointerId !== drag.pointerId) return;
            moveTo(drag.x + event.clientX - drag.pointerX, drag.y + event.clientY - drag.pointerY);
        });
        const stopDragging = (event: PointerEvent): void => {
            if (drag?.pointerId === event.pointerId) drag = null;
        };
        handle.addEventListener("pointerup", stopDragging);
        handle.addEventListener("pointercancel", stopDragging);
        return moveTo;
    }

    function attachNavigationListeners(): void {
        const previousButton =
            container.querySelector<HTMLButtonElement>(
                '[data-action="previous-month"]',
            );

        const nextButton =
            container.querySelector<HTMLButtonElement>(
                '[data-action="next-month"]',
            );

        const todayButton =
            container.querySelector<HTMLButtonElement>(
                '[data-action="today"]',
            );

        previousButton?.addEventListener(
            "click",
            () => {
                state =
                    changeMonth(
                        state,
                        -1,
                    );

                editorMode = null;
                selectedWeekStart = null;

                render();
            },
        );

        nextButton?.addEventListener(
            "click",
            () => {
                state =
                    changeMonth(
                        state,
                        1,
                    );

                editorMode = null;
                selectedWeekStart = null;

                render();
            },
        );

        todayButton?.addEventListener(
            "click",
            () => {
                const now =
                    new Date();

                state = {
                    ...state,
                    selectedYear:
                        now.getFullYear(),
                    selectedMonth:
                        now.getMonth() +
                        1,
                };

                editorMode = null;
                selectedWeekStart = null;

                render();
            },
        );
    }

    function attachTabListeners(): void {
        const tabs = Array.from(
            container.querySelectorAll<HTMLButtonElement>(
                "[data-planner-tab]",
            ),
        );

        const activateTab = (
            tab: PlannerTab,
            focus: boolean,
        ): void => {
            activeTab = tab;
            editorMode = null;
            selectedWeekStart = null;
            render();

            if (focus) {
                container.querySelector<HTMLButtonElement>(
                    `[data-planner-tab="${tab}"]`,
                )?.focus();
            }
        };

        tabs.forEach((tab, index) => {
            tab.addEventListener("click", () => {
                const nextTab = tab.dataset.plannerTab as PlannerTab | undefined;
                if (nextTab && nextTab !== activeTab) activateTab(nextTab, false);
            });

            tab.addEventListener("keydown", (event) => {
                let nextIndex: number | null = null;

                if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
                if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
                if (event.key === "Home") nextIndex = 0;
                if (event.key === "End") nextIndex = tabs.length - 1;
                if (nextIndex === null) return;

                event.preventDefault();
                const nextTab = tabs[nextIndex]?.dataset.plannerTab as PlannerTab | undefined;
                if (nextTab) activateTab(nextTab, true);
            });
        });
    }

    function attachCalendarListeners(): void {
        const addButtons =
            container.querySelectorAll<HTMLButtonElement>(
                "[data-add-date]",
            );

        for (
            const button
            of addButtons
        ) {
            button.addEventListener(
                "click",
                (event) => {
                    if ((event.target as HTMLElement).closest("[data-week-focus]")) {
                        activeTab = "weekly";
                        editorMode = null;
                        render();
                        return;
                    }
                    const date =
                        button.dataset.addDate;

                    if (!date) {
                        return;
                    }

                    editorMode = {
                        type: "add",
                        date,
                    };

                    render();
                },
            );
        }

        const shiftButtons =
            container.querySelectorAll<HTMLButtonElement>(
                "[data-edit-shift]",
            );

        for (
            const button
            of shiftButtons
        ) {
            button.addEventListener(
                "click",
                () => {
                    const shiftId =
                        button.dataset.editShift;

                    if (!shiftId) {
                        return;
                    }

                    editorMode = {
                        type: "edit",
                        shiftId,
                    };

                    render();
                },
            );
        }
    }

    function attachDayPlannerListeners(): void {
        if (!editorMode) return;
        const mode = editorMode;
        const dialog = container.querySelector<HTMLDialogElement>("#day-planner-dialog");
        const date = mode.type === "add" ? mode.date :
            state.shifts.find(({ id }) => id === mode.shiftId)?.date;
        if (!dialog || !date) return;
        attachDayPlanningModal(dialog, state, date,
            mode.type === "edit" ? mode.shiftId : null,
            async (upserts, deletions) => {
                const shifts = applyDayPlanningChanges(state.shifts, upserts, deletions);
                await applicationStore.replaceShifts(shifts);
                state = { ...state, shifts };
                editorMode = { type: "add", date };
                render();
            },
            () => { editorMode = null; render(); },
        );
    }
    function attachValidationFilterListeners(): void {
        const filterButtons =
            container.querySelectorAll<HTMLButtonElement>(
                "[data-validation-filter]",
            );

        const issueElements =
            container.querySelectorAll<HTMLElement>(
                "[data-validation-issue]",
            );

        const resultCount =
            container.querySelector<HTMLElement>(
                "#validation-result-count",
            );

        for (
            const button
            of filterButtons
        ) {
            button.addEventListener(
                "click",
                () => {
                    const filter =
                        button.dataset.validationFilter;

                    if (!filter) {
                        return;
                    }

                    assistantFilter = filter;
                    assistantScrollTop = 0;
                    const assistantBody = container.querySelector<HTMLElement>(".planning-assistant-body");
                    if (assistantBody) assistantBody.scrollTop = 0;

                    for (
                        const candidate
                        of filterButtons
                    ) {
                        candidate.classList.toggle(
                            "validation-filter--active",
                            candidate === button,
                        );

                        candidate.setAttribute(
                            "aria-pressed",
                            candidate === button
                                ? "true"
                                : "false",
                        );
                    }

                    let visibleCount = 0;

                    for (
                        const issueElement
                        of issueElements
                    ) {
                        const severity =
                            issueElement.dataset.severity;

                        const category =
                            issueElement.dataset.category;

                        const visible =
                            filter === "all" ||
                            severity === filter ||
                            category === filter;

                        issueElement.hidden =
                            !visible;

                        if (visible) {
                            visibleCount += 1;
                        }
                    }

                    if (resultCount) {
                        resultCount.textContent =
                            `${visibleCount} issue${visibleCount === 1 ? "" : "s"}`;
                    }
                },
            );
        }
    }

    render();
}

function persistenceMessage(error: unknown, fallback: string): string {
    return error instanceof Error ? error.message : fallback;
}

function renderActiveTab(
    activeTab: PlannerTab,
    state: PlannerState,
    editorMode: PlannerEditorMode | null,
    scheduleIssues: ValidationIssue[],
    weekSummaries: EmployeeWeekSummary[],
    assistantOpen: boolean,
    generationFeedback: string | null,
    calendarSelection: CalendarSelection,
    duplicateDestination: DuplicateDestination,
    focusedEmployeeWeek: { employeeId: string; weekStart: string } | null,
    builderDirty: boolean,
    selectedWeekStart: string | null,
): string {
    if (activeTab === "weekly") {
        return renderPlannerWeeklyOverview(state, weekSummaries, focusedEmployeeWeek);
    }

    return renderPlannerCalendar(
        state,
        editorMode,
        scheduleIssues,
        assistantOpen,
        generationFeedback,
        weekSummaries,
        calendarSelection,
        duplicateDestination,
        {
            dirty: builderDirty,
            hardErrorCount: scheduleIssues.filter(({ severity }) => severity === "error").length,
        },
        selectedWeekStart,
    );
}

function changeMonth(
    state: PlannerState,
    amount: number,
): PlannerState {
    const date =
        new Date(
            state.selectedYear,
            state.selectedMonth -
                1 +
                amount,
            1,
        );

    return {
        ...state,
        selectedYear:
            date.getFullYear(),
        selectedMonth:
            date.getMonth() +
            1,
    };
}
