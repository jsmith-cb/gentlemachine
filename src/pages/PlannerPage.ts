import { getEmployeeWeekSummaries, getWeekStartDate, minutesToTime, timeToMinutes } from "../services/hoursService";

import {
    isProhibitedOvertimeIssue,
    isSchedulePersistenceBlockingIssue,
    validateShiftChange,
    validatePlannerState,
} from "../services/validationService";

import {
    createInitialPlannerState,
} from "../state/plannerState";

import type { PlannerState, Shift, ValidationIssue } from "../types/planning";
import { attachDayPlanningModal } from "./DayPlanningModal";
import { applyDayPlanningChanges, moveShiftWithinDay } from "../services/dayPlanningService";
import { generateShiftsForWeek } from "../services/generationService";
import { evaluateSoftRules } from "../services/softRulesService";

import {
    renderPlannerCalendar,
} from "./PlannerCalendar";

import type {
    CalendarSelection,
    DuplicateDestination,
    PlannerEditorMode,
} from "./PlannerCalendar";


import type { CrewApplicationStore } from "../state/CrewApplicationStore";
import { duplicateDayToDates,duplicateShiftToDate,duplicateWeekToWeek } from "../services/scheduleBuilderService";
import { proposeEmployeeShiftForDay } from "../services/weeklyPlanningService";
import { confirmDiscardUnsavedChanges, type PageChangeGuard } from "../components/UnsavedChanges";
import { getShiftBreakMinutes } from "../services/breakPolicyService";
import {
    getOperatingHoursForDate,
} from "../services/storeHoursService";
import { weekHolidayResolutionStatus } from "../services/publicHolidayAccountingService";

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

export type DraftGenerationOutcome = "blocked" | "unresolved-holiday" | "no-result" | "generated";

function updateWeeklyShiftBreakIndicator(
    shiftBlock: HTMLElement,
    shift: Shift,
    state: PlannerState,
): void {
    const breakMinutes = getShiftBreakMinutes(shift, state.breakPolicy);
    let indicator = shiftBlock.querySelector<HTMLElement>("[data-week-shift-break]");
    if (breakMinutes === 0) {
        indicator?.remove();
        return;
    }
    if (!indicator) {
        indicator = document.createElement("span");
        indicator.className = "weekly-mini-shift-break";
        indicator.dataset.weekShiftBreak = "";
        const icon = document.createElement("span");
        icon.ariaHidden = "true";
        icon.textContent = "☕";
        indicator.append(icon, document.createTextNode(" "));
        shiftBlock.querySelector(":scope > div")?.append(indicator);
    }
    indicator.setAttribute("aria-label", `Break: ${breakMinutes} minutes`);
    const textNode = [...indicator.childNodes].find((node) => node.nodeType === Node.TEXT_NODE);
    if (textNode) textNode.textContent = ` ${breakMinutes} min`;
    else indicator.append(document.createTextNode(` ${breakMinutes} min`));
}

export function planningWeekHasShifts(state: PlannerState, weekStart: string): boolean {
    const weekEnd = addDaysToDate(weekStart, 6);
    return state.shifts.some(({ date }) => date >= weekStart && date <= weekEnd);
}

export function generateDraftForEmptyPlanningWeek(state: PlannerState, weekStart: string): {
    state: PlannerState;
    outcome: DraftGenerationOutcome;
} {
    if (planningWeekHasShifts(state, weekStart)) {
        return { state, outcome: "blocked" };
    }
    if (weekHolidayResolutionStatus(state, weekStart, addDaysToDate(weekStart, 6)) === "unresolved") {
        return { state, outcome: "unresolved-holiday" };
    }

    const { shifts } = generateShiftsForWeek(
        state.employees,
        state.vacations,
        state.storeHours,
        weekStart,
        state.shifts,
        state.softRules,
        state.sicknesses,
        state.minimumScheduledMinutesPerDay,
        state.maximumScheduledMinutesPerDay,
        state.breakPolicy,
        state.operatingExceptions,
        state.publicHolidayCredits,
    );

    if (shifts.length === 0) {
        return { state, outcome: "no-result" };
    }

    return {
        state: { ...state, shifts: [...state.shifts, ...shifts] },
        outcome: "generated",
    };
}

function addDaysToDate(date: string, days: number): string {
    const [year, month, day] = date.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function issueBelongsToWeek(issue: ValidationIssue, weekStart: string): boolean {
    const weekEnd = addDaysToDate(weekStart, 6);
    return (issue.date !== undefined && issue.date >= weekStart && issue.date <= weekEnd) ||
        issue.weekStart === weekStart || issue.message.includes(`${weekStart}–${weekEnd}`);
}

function shiftCollectionsMatch(left: readonly Shift[], right: readonly Shift[]): boolean {
    const normalize = (shifts: readonly Shift[]): string => JSON.stringify([...shifts]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map(({ id, employeeId, date, start, end }) => ({ id, employeeId, date, start, end })));
    return normalize(left) === normalize(right);
}

export function weekHasWorkingChanges(
    confirmed: readonly Shift[],
    working: readonly Shift[],
    weekStart: string,
): boolean {
    const weekEnd = addDaysToDate(weekStart, 6);
    const belongsToWeek = ({ date }: Shift): boolean => date >= weekStart && date <= weekEnd;
    return !shiftCollectionsMatch(confirmed.filter(belongsToWeek), working.filter(belongsToWeek));
}

export function createWeekSaveTransaction(
    confirmed: readonly Shift[],
    working: readonly Shift[],
    weekStart: string,
): { shiftsToPersist: Shift[]; hasRemainingChanges: boolean } {
    const weekEnd = addDaysToDate(weekStart, 6);
    const belongsToWeek = ({ date }: Shift): boolean => date >= weekStart && date <= weekEnd;
    const shiftsToPersist = [
        ...confirmed.filter((shift) => !belongsToWeek(shift)),
        ...working.filter(belongsToWeek),
    ];
    return {
        shiftsToPersist,
        hasRemainingChanges: !shiftCollectionsMatch(working, shiftsToPersist),
    };
}

export function createWeekDiscardTransaction(
    confirmed: readonly Shift[],
    working: readonly Shift[],
    weekStart: string,
): { shiftsAfterDiscard: Shift[]; hasRemainingChanges: boolean } {
    const weekEnd = addDaysToDate(weekStart, 6);
    const belongsToWeek = ({ date }: Shift): boolean => date >= weekStart && date <= weekEnd;
    const shiftsAfterDiscard = [
        ...working.filter((shift) => !belongsToWeek(shift)),
        ...confirmed.filter(belongsToWeek),
    ];
    return {
        shiftsAfterDiscard,
        hasRemainingChanges: !shiftCollectionsMatch(shiftsAfterDiscard, confirmed),
    };
}

export function createShiftDeleteTransaction(
    confirmed: readonly Shift[],
    working: readonly Shift[],
    shiftId: string,
): { shiftsToPersist: Shift[]; shiftsAfterDelete: Shift[]; hasRemainingChanges: boolean } {
    const shiftsToPersist = confirmed.filter(({ id }) => id !== shiftId);
    const shiftsAfterDelete = working.filter(({ id }) => id !== shiftId);
    return {
        shiftsToPersist,
        shiftsAfterDelete,
        hasRemainingChanges: !shiftCollectionsMatch(shiftsAfterDelete, shiftsToPersist),
    };
}

export function getWeekPersistenceBlockingIssues(
    state: PlannerState,
    candidateShifts: readonly Shift[],
    weekStart: string,
): ValidationIssue[] {
    return validatePlannerState({ ...state, shifts: [...candidateShifts] })
        .filter((issue) => isSchedulePersistenceBlockingIssue(issue) &&
            issueBelongsToWeek(issue, weekStart));
}

function workingScheduleBlockedMessage(issues: readonly ValidationIssue[]): string {
    return issues.some(isProhibitedOvertimeIssue)
        ? "Changes applied to the working schedule. Resolve the remaining overtime before saving this week."
        : "Changes applied to the working schedule. Resolve the remaining schedule errors before saving this week.";
}

export function renderPlannerPage(
    container: HTMLElement,
    applicationStore: CrewApplicationStore,
): PageChangeGuard {
    const canonical = applicationStore.getReadyData();

    let state = createInitialPlannerState(
        [...canonical.shifts], [...canonical.employees], [...canonical.vacations],
        canonical.settings.storeHours, canonical.settings.softRules,
        [...canonical.sicknesses],
        canonical.settings.minimumScheduledMinutesPerDay,
        canonical.settings.maximumScheduledMinutesPerDay,
        canonical.settings.breakPolicy,
        [...canonical.calendarEvents],
        [...canonical.operatingExceptions],
        [...canonical.publicHolidayCredits],
    );

    let editorMode:
        | PlannerEditorMode
        | null = null;

    let assistantOpen = false;
    let assistantPosition: { x: number; y: number } | null = null;
    let assistantFilter = "all";
    let assistantScrollTop = 0;
    let weeklyGenerationFeedback: { weekStart: string; message: string } | null = null;
    let workingScheduleFeedback: string | null = null;
    let workingScheduleFeedbackWeekStart: string | null = null;
    let scheduleSaveInProgress = false;
    let confirmedShifts = [...state.shifts];
    let builderDirty = false;
    let calendarSelection: CalendarSelection = null;
    let duplicateDestination: DuplicateDestination = null;
    let selectedWeekStart: string | null = null;
    let employeeWeekStart: string | null = null;
    let employeeDrawerOpen = false;
    let employeeSearch = "";
    let pendingDeleteShiftId: string | null = null;
    let pendingDeleteError: string | null = null;
    let pendingDeleteWeekStart: string | null = null;
    let pendingDeleteWeekError: string | null = null;
    let weeklyEmployeeSearch = "";
    let weeklySelectedEmployeeId: string | null = null;
    let weeklyDraggedEmployeeId: string | null = null;
    let weeklyDropFeedback: { date: string; message: string; severity: "error" | "success" } | null = null;
    let detachCalendarContextDismiss: (() => void) | null = null;

    function render(): void {
        detachCalendarContextDismiss?.();
        detachCalendarContextDismiss = null;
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

                <div id="planner-tabpanel" class="planner-tabpanel">
                    ${renderPlannerCalendar(
                        state,
                        editorMode,
                        scheduleIssues,
                        assistantOpen,
                        weekSummaries,
                        calendarSelection,
                        duplicateDestination,
                        {
                            dirty: builderDirty,
                            hardErrorCount: scheduleIssues.filter(isSchedulePersistenceBlockingIssue).length,
                            feedback: workingScheduleFeedback,
                            selectedWeekDirty: selectedWeekStart
                                ? weekHasWorkingChanges(confirmedShifts, state.shifts, selectedWeekStart)
                                : false,
                        },
                        selectedWeekStart,
                        {
                            open: employeeDrawerOpen,
                            weekStart: employeeWeekStart ?? defaultWeekStart(state),
                            search: employeeSearch,
                        },
                        pendingDeleteShiftId ? {
                            shiftId: pendingDeleteShiftId,
                            error: pendingDeleteError,
                            staged: shiftDeletionRequiresDraft(pendingDeleteShiftId),
                        } : null,
                        {
                            employeeSearch: weeklyEmployeeSearch,
                            selectedEmployeeId: weeklySelectedEmployeeId,
                            dropFeedback: weeklyDropFeedback,
                            generationFeedback: selectedWeekStart &&
                                weeklyGenerationFeedback?.weekStart === selectedWeekStart
                                ? weeklyGenerationFeedback.message : null,
                        },
                        pendingDeleteWeekStart
                            ? { weekStart: pendingDeleteWeekStart, error: pendingDeleteWeekError }
                            : null,
                    )}
                </div>
            </section>
        `;

        attachNavigationListeners();
        attachCalendarListeners();
        attachWeeklyWorkspaceListeners();
        attachDayPlannerListeners();
        attachContextualBuilderListeners(scheduleIssues);
        attachCalendarContextDismissListeners();
        attachDeleteShiftListeners();
        attachDeleteWeekListeners();
        attachEmployeeDrawerListeners();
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

    function attachContextualBuilderListeners(scheduleIssues:ValidationIssue[]):void{
        const stage=(shifts:typeof state.shifts)=>{state={...state,shifts};builderDirty=true;duplicateDestination=null;render();};const ids=()=>crypto.randomUUID();
        container.querySelectorAll<HTMLButtonElement>("[data-select-shift]").forEach((button)=>button.addEventListener("click",()=>{const id=button.dataset.selectShift;if(id){calendarSelection=calendarSelection?.type==="shift"&&calendarSelection.id===id?null:{type:"shift",id};render();}}));
        container.querySelectorAll<HTMLButtonElement>("[data-select-day]").forEach((button)=>button.addEventListener("click",()=>{const date=button.dataset.selectDay;if(date){calendarSelection=calendarSelection?.type==="day"&&calendarSelection.date===date?null:{type:"day",date};render();}}));
        container.querySelectorAll<HTMLButtonElement>("[data-select-week]").forEach((button)=>button.addEventListener("click",()=>{const weekStart=button.dataset.selectWeek;if(weekStart){employeeWeekStart=weekStart;calendarSelection=calendarSelection?.type==="week"&&calendarSelection.weekStart===weekStart?null:{type:"week",weekStart};render();}}));
        container.querySelector<HTMLButtonElement>("[data-duplicate-shift]")?.addEventListener("click",(event)=>{const shiftId=(event.currentTarget as HTMLButtonElement).dataset.duplicateShift;const source=state.shifts.find(({id})=>id===shiftId);if(source)stage([...state.shifts,{...source,id:ids()}]);});
        container.querySelector<HTMLButtonElement>("[data-copy-shift-next]")?.addEventListener("click",(event)=>{const shiftId=(event.currentTarget as HTMLButtonElement).dataset.copyShiftNext;const source=state.shifts.find(({id})=>id===shiftId);if(source)stage(duplicateShiftToDate(state.shifts,source.id,nextOpenDate(source.date),ids));});
        container.querySelector<HTMLButtonElement>("[data-copy-shift-choose]")?.addEventListener("click",(event)=>{const sourceId=(event.currentTarget as HTMLButtonElement).dataset.copyShiftChoose;if(sourceId){duplicateDestination={type:"shift",sourceId};render();}});
        container.querySelectorAll<HTMLButtonElement>("[data-delete-shift]").forEach((button)=>button.addEventListener("click",()=>{
            const shiftId=button.dataset.deleteShift;
            if(!shiftId)return;
            if(button.closest("#weekly-workspace-dialog")){
                const shift=state.shifts.find(({id})=>id===shiftId);
                state={...state,shifts:state.shifts.filter(({id})=>id!==shiftId)};
                builderDirty=true;
                weeklyDropFeedback=shift?{
                    date:shift.date,
                    message:"Shift removed from the working week. Save the week to confirm.",
                    severity:"success",
                }:weeklyDropFeedback;
                calendarSelection=null;
                render();
                return;
            }
            pendingDeleteShiftId=shiftId;
            pendingDeleteError=null;
            render();
        }));
        container.querySelector<HTMLButtonElement>("[data-duplicate-day-next]")?.addEventListener("click",(event)=>{const source=(event.currentTarget as HTMLButtonElement).dataset.duplicateDayNext;if(source)stage(duplicateDayToDates(state.shifts,source,[nextOpenDate(source)],ids));});
        container.querySelector<HTMLButtonElement>("[data-duplicate-day-week]")?.addEventListener("click",(event)=>{const source=(event.currentTarget as HTMLButtonElement).dataset.duplicateDayWeek;if(source)stage(duplicateDayToDates(state.shifts,source,openDatesInWeek(source).filter(date=>date!==source),ids));});
        container.querySelector<HTMLButtonElement>("[data-duplicate-day-month]")?.addEventListener("click",(event)=>{const source=(event.currentTarget as HTMLButtonElement).dataset.duplicateDayMonth;if(source){const weekday=new Date(`${source}T00:00:00`).getDay();stage(duplicateDayToDates(state.shifts,source,openDatesInMonth().filter(date=>date>source&&new Date(`${date}T00:00:00`).getDay()===weekday),ids));}});
        container.querySelector<HTMLButtonElement>("[data-duplicate-day-choose]")?.addEventListener("click",(event)=>{const sourceDate=(event.currentTarget as HTMLButtonElement).dataset.duplicateDayChoose;if(sourceDate){duplicateDestination={type:"day",sourceDate};render();}});
        container.querySelector<HTMLButtonElement>("[data-duplicate-week-next]")?.addEventListener("click",(event)=>{const source=(event.currentTarget as HTMLButtonElement).dataset.duplicateWeekNext;if(source)stage(duplicateWeekToWeek(state.shifts,source,addDays(source,7),ids));});
        container.querySelector<HTMLButtonElement>("[data-duplicate-week-remaining]")?.addEventListener("click",(event)=>{const source=(event.currentTarget as HTMLButtonElement).dataset.duplicateWeekRemaining;if(!source)return;let shifts=state.shifts;for(const target of weekStartsInMonth().filter(week=>week>source))shifts=duplicateWeekToWeek(shifts,source,target,ids);stage(shifts);});
        container.querySelector<HTMLButtonElement>("[data-duplicate-week-choose]")?.addEventListener("click",(event)=>{const sourceWeekStart=(event.currentTarget as HTMLButtonElement).dataset.duplicateWeekChoose;if(sourceWeekStart){duplicateDestination={type:"week",sourceWeekStart};render();}});
        container.querySelectorAll<HTMLButtonElement>("[data-close-duplicate]").forEach(button=>button.addEventListener("click",()=>{duplicateDestination=null;render();}));
        container.querySelector<HTMLFormElement>("[data-duplicate-destination]")?.addEventListener("submit",(event)=>{event.preventDefault();if(!duplicateDestination)return;const data=new FormData(event.currentTarget as HTMLFormElement);if(duplicateDestination.type==="shift")stage(duplicateShiftToDate(state.shifts,duplicateDestination.sourceId,String(data.get("targetDate")),ids));else if(duplicateDestination.type==="day")stage(duplicateDayToDates(state.shifts,duplicateDestination.sourceDate,data.getAll("targetDate").map(String),ids));else stage(duplicateWeekToWeek(state.shifts,duplicateDestination.sourceWeekStart,String(data.get("targetWeek")),ids));});
        container.querySelectorAll<HTMLElement>("[data-cancel-builder]").forEach((button) => button.addEventListener("click",()=>{
            if (selectedWeekStart && button.closest("#weekly-workspace-dialog")) {
                const discard = createWeekDiscardTransaction(
                    confirmedShifts, state.shifts, selectedWeekStart,
                );
                state={...state,shifts:discard.shiftsAfterDiscard};
                builderDirty=discard.hasRemainingChanges;
                if (workingScheduleFeedbackWeekStart === selectedWeekStart) {
                    workingScheduleFeedback=null;
                    workingScheduleFeedbackWeekStart=null;
                }
                weeklyDropFeedback=null;
                weeklyGenerationFeedback=discard.hasRemainingChanges ? {
                    weekStart:selectedWeekStart,
                    message:"Week changes discarded. Other unsaved schedule changes remain.",
                }:null;
                render();
                return;
            }
            state={...state,shifts:[...confirmedShifts]};
            builderDirty=false;
            workingScheduleFeedback=null;
            workingScheduleFeedbackWeekStart=null;
            weeklyGenerationFeedback=null;
            render();
        }));
        container.querySelectorAll<HTMLButtonElement>("[data-save-builder]").forEach((button) => button.addEventListener("click",async()=>{
            if (scheduleSaveInProgress) return;
            const weekStart = selectedWeekStart;
            const weekSave = button.dataset.saveBuilder === "week" && weekStart
                ? createWeekSaveTransaction(confirmedShifts, state.shifts, weekStart)
                : null;
            const shiftsToPersist = weekSave?.shiftsToPersist ?? state.shifts;
            const issuesToValidate = weekSave
                ? validatePlannerState({ ...state, shifts: shiftsToPersist })
                : scheduleIssues;
            const blocksSave = weekSave && weekStart
                ? issuesToValidate.some((issue) =>
                    isSchedulePersistenceBlockingIssue(issue) && issueBelongsToWeek(issue, weekStart))
                : issuesToValidate.some(isSchedulePersistenceBlockingIssue);
            if(blocksSave){
                const message = workingScheduleBlockedMessage(
                    issuesToValidate.filter((issue) => isSchedulePersistenceBlockingIssue(issue) &&
                        (!weekStart || issueBelongsToWeek(issue, weekStart))),
                );
                workingScheduleFeedback=message;
                workingScheduleFeedbackWeekStart=weekStart;
                if (weekStart) weeklyGenerationFeedback={weekStart,message};
                render();
                return;
            }
            scheduleSaveInProgress=true;
            button.disabled=true;
            button.textContent="Saving…";
            container.querySelector<HTMLButtonElement>("[data-close-weekly-workspace]")?.setAttribute("disabled", "");
            try {
                await applicationStore.replaceShifts(shiftsToPersist);
                confirmedShifts=[...shiftsToPersist];
                builderDirty=!shiftCollectionsMatch(state.shifts,confirmedShifts);
                if (!weekStart || workingScheduleFeedbackWeekStart === weekStart) {
                    workingScheduleFeedback=null;
                    workingScheduleFeedbackWeekStart=null;
                }
                if (weekStart) {
                    weeklyGenerationFeedback = {
                        weekStart,
                        message: builderDirty
                            ? "Week saved. Other unsaved schedule changes remain."
                            : "Week saved.",
                    };
                } else {
                    weeklyGenerationFeedback=null;
                }
            } catch (error) {
                const message=persistenceMessage(error,"The schedule could not be saved.");
                workingScheduleFeedback=message;
                workingScheduleFeedbackWeekStart=weekStart;
                if (weekStart) weeklyGenerationFeedback={weekStart,message};
            } finally {
                scheduleSaveInProgress=false;
                render();
            }
        }));
    }

    function attachCalendarContextDismissListeners(): void {
        if (!calendarSelection) return;
        const document = container.ownerDocument;
        const dismissOnClick = (event: Event): void => {
            const target = event.target as HTMLElement | null;
            if (target?.closest(".calendar-context-popover, [data-select-shift], [data-select-day], [data-select-week]")) return;
            calendarSelection = null;
            render();
        };
        const dismissOnEscape = (event: KeyboardEvent): void => {
            if (event.key !== "Escape") return;
            calendarSelection = null;
            render();
        };
        document.addEventListener("click", dismissOnClick);
        document.addEventListener("keydown", dismissOnEscape);
        detachCalendarContextDismiss = () => {
            document.removeEventListener("click", dismissOnClick);
            document.removeEventListener("keydown", dismissOnEscape);
        };
    }

    function attachDeleteShiftListeners(): void {
        const dialog = container.querySelector<HTMLDialogElement>("#delete-shift-dialog");
        if (!dialog || !pendingDeleteShiftId) return;
        dialog.showModal();
        const cancel = (): void => dialog.close();
        dialog.querySelectorAll("[data-cancel-delete-shift]").forEach((button) => {
            button.addEventListener("click", cancel);
        });
        dialog.addEventListener("close", () => {
            pendingDeleteShiftId = null;
            pendingDeleteError = null;
            render();
        });
        dialog.querySelector<HTMLButtonElement>("[data-confirm-delete-shift]")?.addEventListener("click", async () => {
            const shiftId = pendingDeleteShiftId;
            if (!shiftId) return;
            const shift = state.shifts.find(({ id }) => id === shiftId) ??
                confirmedShifts.find(({ id }) => id === shiftId);
            if (!shift) return;
            const deletion = createShiftDeleteTransaction(confirmedShifts, state.shifts, shiftId);
            const weekStart = getWeekStartDate(shift.date);
            const blockingIssues = getWeekPersistenceBlockingIssues(
                state, deletion.shiftsToPersist, weekStart,
            );
            if (blockingIssues.length) {
                state = { ...state, shifts: deletion.shiftsAfterDelete };
                builderDirty = true;
                workingScheduleFeedback = workingScheduleBlockedMessage(blockingIssues);
                workingScheduleFeedbackWeekStart = weekStart;
                weeklyGenerationFeedback = {
                    weekStart,
                    message: workingScheduleFeedback,
                };
                calendarSelection = null;
                pendingDeleteShiftId = null;
                pendingDeleteError = null;
                render();
                return;
            }
            try {
                await applicationStore.replaceShifts(deletion.shiftsToPersist);
                state = { ...state, shifts: deletion.shiftsAfterDelete };
                confirmedShifts = [...deletion.shiftsToPersist];
                builderDirty = deletion.hasRemainingChanges;
                if (workingScheduleFeedbackWeekStart === weekStart) {
                    workingScheduleFeedback = null;
                    workingScheduleFeedbackWeekStart = null;
                }
                calendarSelection = null;
                pendingDeleteShiftId = null;
                pendingDeleteError = null;
                render();
            } catch (error) {
                pendingDeleteError = persistenceMessage(error, "The shift could not be deleted.");
                render();
            }
        });
    }

    function attachWeeklyWorkspaceListeners(): void {
        container.querySelectorAll<HTMLButtonElement>("[data-open-week]").forEach((button) => {
            button.addEventListener("click", () => {
                const weekStart = button.dataset.openWeek;
                if (!weekStart) return;
                selectedWeekStart = weekStart;
                employeeWeekStart = weekStart;
                weeklyDropFeedback = null;
                editorMode = null;
                render();
            });
        });
        const dialog = container.querySelector<HTMLDialogElement>("#weekly-workspace-dialog");
        if (!dialog || !selectedWeekStart) return;
        dialog.showModal();
        dialog.addEventListener("wheel", (event) => {
            if (event.ctrlKey || event.deltaY === 0 || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
            const body = dialog.querySelector<HTMLElement>(".weekly-workspace-body");
            if (!body) return;
            const target = event.target instanceof Element ? event.target : null;
            const nestedScroller = target?.closest<HTMLElement>(
                ".weekly-workspace-scroll, .weekly-roster-list",
            );
            const canScroll = (element: HTMLElement): boolean => {
                if (element.scrollHeight <= element.clientHeight) return false;
                return event.deltaY < 0
                    ? element.scrollTop > 0
                    : element.scrollTop + element.clientHeight < element.scrollHeight - 1;
            };
            const destination = nestedScroller && canScroll(nestedScroller) ? nestedScroller : body;
            if (!canScroll(destination)) return;
            event.preventDefault();
            destination.scrollBy({ top: event.deltaY, behavior: "auto" });
        }, { passive: false });
        dialog.querySelector<HTMLButtonElement>("[data-delete-week]")?.addEventListener("click", () => {
            if (!selectedWeekStart || weekHasWorkingChanges(confirmedShifts, state.shifts, selectedWeekStart)) return;
            pendingDeleteWeekStart = selectedWeekStart;
            pendingDeleteWeekError = null;
            render();
        });
        dialog.querySelector<HTMLButtonElement>("[data-generate-week]")?.addEventListener("click", () => {
            const weekStart = selectedWeekStart;
            if (!weekStart || weekHasWorkingChanges(confirmedShifts, state.shifts, weekStart) ||
                planningWeekHasShifts(state, weekStart)) {
                render();
                return;
            }
            const result = generateDraftForEmptyPlanningWeek(state, weekStart);
            if (result.outcome === "generated") {
                state = result.state;
                builderDirty = true;
                weeklyGenerationFeedback = {
                    weekStart,
                    message: "Draft created. Review the week, then save or discard the changes.",
                };
            } else if (result.outcome === "no-result") {
                weeklyGenerationFeedback = {
                    weekStart,
                    message: "No shifts could be created. Review team availability, time off, and target hours.",
                };
            } else if (result.outcome === "unresolved-holiday") {
                weeklyGenerationFeedback = {
                    weekStart,
                    message: "Automatic generation is unavailable because this week contains a public holiday with unresolved contractual entitlement. You can continue planning manually.",
                };
            }
            render();
        });
        dialog.querySelector("[data-close-weekly-workspace]")?.addEventListener("click", () => {
            if (!scheduleSaveInProgress) dialog.close();
        });
        dialog.addEventListener("cancel", (event) => {
            if (scheduleSaveInProgress) event.preventDefault();
        });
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
        let suppressWeeklyShiftClick = false;
        const stageWeeklyShiftChange = (original: PlannerState["shifts"][number], updated: PlannerState["shifts"][number], action: string): void => {
            const nextState = { ...state, shifts: state.shifts.map((candidate) =>
                candidate.id === original.id && candidate.date === original.date ? updated : candidate) };
            const overtimeIncrease = validateShiftChange(state, nextState, updated, original)
                .find(isProhibitedOvertimeIssue);
            if (overtimeIncrease) {
                weeklyDropFeedback = {
                    date: updated.date,
                    message: overtimeIncrease.message,
                    severity: "error",
                };
                render();
                return;
            }
            const issue = validatePlannerState(nextState).find((candidate) =>
                candidate.severity === "error" && candidate.date === original.date &&
                (!candidate.employeeId || candidate.employeeId === original.employeeId));
            state = nextState;
            builderDirty = true;
            weeklyDropFeedback = {
                date: original.date,
                message: issue?.message ?? `${action} ${updated.start}–${updated.end}. Save the week to confirm.`,
                severity: issue ? "error" : "success",
            };
            render();
        };
        dialog.querySelectorAll<HTMLElement>("[data-edit-week-shift]").forEach((shiftBlock) => {
            const openForEditing = (event: Event): void => {
                if ((event.target as HTMLElement).closest("[data-delete-shift]")) return;
                if (suppressWeeklyShiftClick) { suppressWeeklyShiftClick = false; return; }
                const shiftId = shiftBlock.dataset.editWeekShift;
                const date = shiftBlock.dataset.editWeekDate;
                if (!shiftId || !date) return;
                editorMode = { type: "edit", shiftId, date };
                render();
            };
            shiftBlock.addEventListener("click", (event) => {
                if ((event.target as HTMLElement).closest("[data-week-resize]")) return;
                if (suppressWeeklyShiftClick) { suppressWeeklyShiftClick = false; return; }
                dialog.querySelectorAll(".weekly-mini-shift--resizing").forEach((candidate) =>
                    candidate.classList.remove("weekly-mini-shift--resizing"));
                shiftBlock.classList.add("weekly-mini-shift--resizing");
            });
            shiftBlock.addEventListener("dblclick", (event) => {
                if ((event.target as HTMLElement).closest("[data-delete-shift]")) return;
                event.preventDefault();
                openForEditing(event);
            });
            shiftBlock.addEventListener("keydown", (event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                openForEditing(event);
            });
            shiftBlock.addEventListener("pointerdown", (event) => {
                if ((event.target as HTMLElement).closest("[data-delete-shift]")) return;
                const resizeHandle = (event.target as HTMLElement).closest<HTMLElement>("[data-week-resize]");
                const shiftId = shiftBlock.dataset.editWeekShift;
                const date = shiftBlock.dataset.editWeekDate;
                const timeline = shiftBlock.closest<HTMLElement>("[data-week-timeline]");
                const original = state.shifts.find((candidate) =>
                    candidate.id === shiftId && candidate.date === date);
                if (!shiftId || !date || !timeline || !original) return;
                const opening = Number(timeline.dataset.openingMinutes);
                const closing = Number(timeline.dataset.closingMinutes);
                const timelineHeight = timeline.getBoundingClientRect().height;
                if (!Number.isFinite(opening) || !Number.isFinite(closing) || timelineHeight <= 0) return;
                const pointerId = event.pointerId;
                const pointerY = event.clientY;
                if (resizeHandle) {
                    const edge = resizeHandle.dataset.weekResize as "start" | "end";
                    let resizedShift = original;
                    let resized = false;
                    resizeHandle.setPointerCapture(pointerId);
                    const resizeBlock = (moveEvent: PointerEvent): void => {
                        if (moveEvent.pointerId !== pointerId) return;
                        const rawDelta = (moveEvent.clientY - pointerY) / timelineHeight * (closing - opening);
                        const snappedDelta = Math.round(rawDelta / 30) * 30;
                        if (snappedDelta === 0 && !resized) return;
                        const originalStart = timeToMinutes(original.start);
                        const originalEnd = timeToMinutes(original.end);
                        resized = true;
                        suppressWeeklyShiftClick = true;
                        resizedShift = edge === "start"
                            ? { ...original, start: minutesToTime(Math.max(opening, Math.min(originalEnd - 30, originalStart + snappedDelta))) }
                            : { ...original, end: minutesToTime(Math.min(closing, Math.max(originalStart + 30, originalEnd + snappedDelta))) };
                        const duration = closing - opening;
                        shiftBlock.style.top = `${(timeToMinutes(resizedShift.start) - opening) / duration * 100}%`;
                        shiftBlock.style.height = `${(timeToMinutes(resizedShift.end) - timeToMinutes(resizedShift.start)) / duration * 100}%`;
                        const label = shiftBlock.querySelector<HTMLElement>("[data-week-shift-time]");
                        if (label) label.textContent = `${resizedShift.start}\n${resizedShift.end}\nUnsaved`;
                        updateWeeklyShiftBreakIndicator(shiftBlock, resizedShift, state);
                    };
                    const finishResize = (finishEvent: PointerEvent): void => {
                        if (finishEvent.pointerId !== pointerId) return;
                        resizeHandle.removeEventListener("pointermove", resizeBlock);
                        resizeHandle.removeEventListener("pointerup", finishResize);
                        resizeHandle.removeEventListener("pointercancel", finishResize);
                        if (resized && (resizedShift.start !== original.start || resizedShift.end !== original.end)) {
                            stageWeeklyShiftChange(original, resizedShift, "Shift resized to");
                        }
                        window.setTimeout(() => { suppressWeeklyShiftClick = false; }, 0);
                    };
                    resizeHandle.addEventListener("pointermove", resizeBlock);
                    resizeHandle.addEventListener("pointerup", finishResize);
                    resizeHandle.addEventListener("pointercancel", finishResize);
                    event.stopPropagation();
                    event.preventDefault();
                    return;
                }
                let movedShift = original;
                let moved = false;
                shiftBlock.setPointerCapture(pointerId);
                const moveBlock = (moveEvent: PointerEvent): void => {
                    if (moveEvent.pointerId !== pointerId) return;
                    const duration = closing - opening;
                    const rawDelta = (moveEvent.clientY - pointerY) / timelineHeight * duration;
                    const snappedDelta = Math.round(rawDelta / 30) * 30;
                    if (snappedDelta === 0 && !moved) return;
                    moved = true;
                    suppressWeeklyShiftClick = true;
                    movedShift = moveShiftWithinDay(original, snappedDelta, opening, closing);
                    const top = (timeToMinutes(movedShift.start) - opening) / duration * 100;
                    shiftBlock.style.top = `${top}%`;
                    shiftBlock.classList.add("weekly-mini-shift--moving");
                    const label = shiftBlock.querySelector<HTMLElement>("[data-week-shift-time]");
                    if (label) label.textContent = `${movedShift.start}\n${movedShift.end}\nUnsaved`;
                };
                const finishMove = (finishEvent: PointerEvent): void => {
                    if (finishEvent.pointerId !== pointerId) return;
                    shiftBlock.removeEventListener("pointermove", moveBlock);
                    shiftBlock.removeEventListener("pointerup", finishMove);
                    shiftBlock.removeEventListener("pointercancel", finishMove);
                    if (moved && (movedShift.start !== original.start || movedShift.end !== original.end)) {
                        stageWeeklyShiftChange(original, movedShift, "Shift moved to");
                    } else {
                        shiftBlock.classList.remove("weekly-mini-shift--moving");
                    }
                    window.setTimeout(() => { suppressWeeklyShiftClick = false; }, 0);
                };
                shiftBlock.addEventListener("pointermove", moveBlock);
                shiftBlock.addEventListener("pointerup", finishMove);
                shiftBlock.addEventListener("pointercancel", finishMove);
                event.preventDefault();
            });
        });
        const updateDropTarget = (target: HTMLElement, employeeId: string): boolean => {
            const date = target.dataset.weekDropDate;
            if (!date) return false;
            const proposal = proposeEmployeeShiftForDay(state, employeeId, date, () => "weekly-drop-preview");
            target.classList.toggle("weekly-workspace-day--drop-valid", proposal.valid);
            target.classList.toggle("weekly-workspace-day--drop-invalid", !proposal.valid);
            const feedback = target.querySelector<HTMLElement>("[data-week-drop-feedback]");
            if (feedback) {
                feedback.hidden = proposal.valid;
                feedback.textContent = proposal.valid ? "" : proposal.message;
                feedback.className = `weekly-drop-feedback weekly-drop-feedback--${proposal.valid ? "idle" : "error"}`;
            }
            return proposal.valid;
        };
        const clearDropTargets = (): void => {
            dialog.querySelectorAll<HTMLElement>("[data-week-drop-date]").forEach((target) => {
                target.classList.remove("weekly-workspace-day--drop-valid", "weekly-workspace-day--drop-invalid");
            });
        };
        dialog.querySelectorAll<HTMLButtonElement>("[data-drag-employee]").forEach((person) => {
            person.addEventListener("click", () => {
                weeklySelectedEmployeeId = person.dataset.dragEmployee ?? null;
                dialog.querySelectorAll("[data-drag-employee]").forEach((candidate) =>
                    candidate.classList.toggle("weekly-roster-person--selected", candidate === person));
            });
            person.addEventListener("dragstart", (event) => {
                const employeeId = person.dataset.dragEmployee;
                if (!employeeId || !event.dataTransfer) return;
                weeklyDraggedEmployeeId = employeeId;
                weeklySelectedEmployeeId = employeeId;
                event.dataTransfer.setData("text/plain", employeeId);
                event.dataTransfer.effectAllowed = "copy";
                dialog.classList.add("weekly-workspace-dialog--dragging");
            });
            person.addEventListener("dragend", () => {
                weeklyDraggedEmployeeId = null;
                dialog.classList.remove("weekly-workspace-dialog--dragging");
                clearDropTargets();
            });
        });
        dialog.querySelectorAll<HTMLElement>("[data-week-drop-date]").forEach((target) => {
            target.addEventListener("dragover", (event) => {
                if (!weeklyDraggedEmployeeId) return;
                event.preventDefault();
                if (event.dataTransfer) {
                    event.dataTransfer.dropEffect = updateDropTarget(target, weeklyDraggedEmployeeId)
                        ? "copy" : "none";
                }
            });
            target.addEventListener("dragleave", (event) => {
                if (target.contains(event.relatedTarget as Node | null)) return;
                target.classList.remove("weekly-workspace-day--drop-valid", "weekly-workspace-day--drop-invalid");
            });
            target.addEventListener("drop", (event) => {
                event.preventDefault();
                const employeeId = event.dataTransfer?.getData("text/plain") || weeklyDraggedEmployeeId;
                const date = target.dataset.weekDropDate;
                if (!employeeId || !date) return;
                const proposal = proposeEmployeeShiftForDay(state, employeeId, date, () => crypto.randomUUID());
                weeklyDraggedEmployeeId = null;
                if (!proposal.valid) {
                    weeklyDropFeedback = { date, message: proposal.message, severity: "error" };
                    render();
                    return;
                }
                const shifts = [...state.shifts, proposal.shift];
                state = { ...state, shifts };
                builderDirty = true;
                weeklyDropFeedback = {
                    date,
                    message: `Shift added: ${proposal.shift.start}–${proposal.shift.end}. Save the week to confirm.`,
                    severity: "success",
                };
                render();
            });
        });
        dialog.querySelector<HTMLInputElement>("[data-weekly-roster-search]")?.addEventListener("input", (event) => {
            weeklyEmployeeSearch = (event.currentTarget as HTMLInputElement).value;
            const query = weeklyEmployeeSearch.trim().toLocaleLowerCase();
            dialog.querySelectorAll<HTMLElement>("[data-drag-employee]").forEach((person) => {
                person.hidden = Boolean(query) && !(person.dataset.employeeName ?? "").includes(query);
            });
        });
    }

    function attachDeleteWeekListeners(): void {
        const dialog = container.querySelector<HTMLDialogElement>("#delete-week-dialog");
        if (!dialog || !pendingDeleteWeekStart) return;
        dialog.showModal();
        const cancel = (): void => dialog.close();
        dialog.querySelectorAll("[data-cancel-delete-week]").forEach((button) =>
            button.addEventListener("click", cancel));
        dialog.addEventListener("close", () => {
            pendingDeleteWeekStart = null;
            pendingDeleteWeekError = null;
            render();
        });
        dialog.querySelector<HTMLButtonElement>("[data-confirm-delete-week]")?.addEventListener("click", async () => {
            const weekStart = pendingDeleteWeekStart;
            if (!weekStart) return;
            const weekEnd = addDaysToDate(weekStart, 6);
            const outsideDeletedWeek = ({ date }: Shift): boolean => date < weekStart || date > weekEnd;
            const shiftsToPersist = confirmedShifts.filter(outsideDeletedWeek);
            const workingShifts = state.shifts.filter(outsideDeletedWeek);
            try {
                await applicationStore.replaceShifts(shiftsToPersist);
                state = { ...state, shifts: workingShifts };
                confirmedShifts = [...shiftsToPersist];
                builderDirty = !shiftCollectionsMatch(workingShifts, confirmedShifts);
                weeklyGenerationFeedback = null;
                pendingDeleteWeekStart = null;
                pendingDeleteWeekError = null;
                render();
            } catch (error) {
                pendingDeleteWeekError = persistenceMessage(error, "The week could not be deleted.");
                render();
            }
        });
    }

    function attachEmployeeDrawerListeners(): void {
        container.querySelectorAll<HTMLButtonElement>("[data-toggle-employees]").forEach((button) => {
            button.addEventListener("click", () => {
                employeeWeekStart ??= selectedWeekStart ?? defaultWeekStart(state);
                employeeDrawerOpen = !employeeDrawerOpen;
                container.querySelectorAll<HTMLElement>("[data-employee-drawer]").forEach((drawer) => {
                    drawer.hidden = !employeeDrawerOpen;
                });
                container.querySelectorAll<HTMLButtonElement>("[data-toggle-employees]").forEach((trigger) => {
                    trigger.setAttribute("aria-expanded", String(employeeDrawerOpen));
                });
            });
        });
        container.querySelectorAll<HTMLButtonElement>("[data-close-employees]").forEach((button) => {
            button.addEventListener("click", () => {
                employeeDrawerOpen = false;
                container.querySelectorAll<HTMLElement>("[data-employee-drawer]").forEach((drawer) => {
                    drawer.hidden = true;
                });
                container.querySelectorAll<HTMLButtonElement>("[data-toggle-employees]").forEach((trigger) => {
                    trigger.setAttribute("aria-expanded", "false");
                });
            });
        });
        container.querySelectorAll<HTMLInputElement>("[data-employee-search]").forEach((input) => {
            input.addEventListener("input", () => {
                employeeSearch = input.value;
                const query = employeeSearch.trim().toLocaleLowerCase();
                container.querySelectorAll<HTMLElement>("[data-employee-card]").forEach((card) => {
                    card.hidden = Boolean(query) && !(card.dataset.employeeName ?? "").includes(query);
                });
            });
        });
    }

    function openDatesInMonth():string[]{const prefix=`${state.selectedYear}-${String(state.selectedMonth).padStart(2,"0")}-`;return Array.from({length:new Date(state.selectedYear,state.selectedMonth,0).getDate()},(_,index)=>`${prefix}${String(index+1).padStart(2,"0")}`).filter(date=>getOperatingHoursForDate(state.storeHours,date,state.operatingExceptions));}
    function weekStartsInMonth():string[]{return [...new Set(openDatesInMonth().map(date=>{const parsed=new Date(`${date}T00:00:00Z`);const offset=(parsed.getUTCDay()+6)%7;return addDays(date,-offset);}))].sort();}
    function openDatesInWeek(date:string):string[]{const parsed=new Date(`${date}T00:00:00Z`);const start=addDays(date,-((parsed.getUTCDay()+6)%7));return Array.from({length:7},(_,index)=>addDays(start,index)).filter(candidate=>openDatesInMonth().includes(candidate));}
    function nextOpenDate(date:string):string{for(let offset=1;offset<=14;offset+=1){const candidate=addDays(date,offset);if(getOperatingHoursForDate(state.storeHours,candidate,state.operatingExceptions))return candidate;}return date;}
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
                employeeWeekStart = null;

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
                employeeWeekStart = null;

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
                employeeWeekStart = null;

                render();
            },
        );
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
                () => {
                    const date =
                        button.dataset.addDate;

                    if (!date) {
                        return;
                    }

                    editorMode = {
                        type: "add",
                        date,
                    };
                    calendarSelection = null;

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
                    const date = button.dataset.editDate;

                    if (!shiftId || !date) {
                        return;
                    }

                    editorMode = {
                        type: "edit",
                        shiftId,
                        date,
                    };
                    calendarSelection = null;

                    render();
                },
            );
        }
    }

    function attachDayPlannerListeners(): void {
        if (!editorMode) return;
        const mode = editorMode;
        const dialog = container.querySelector<HTMLDialogElement>("#day-planner-dialog");
        const date = mode.date;
        if (!dialog || !date) return;
        attachDayPlanningModal(dialog, state, date,
            mode.type === "edit" ? mode.shiftId : null,
            (upserts, deletions) => {
                if (builderDirty || selectedWeekStart) return "draft";
                const shifts = applyDayPlanningChanges(state.shifts, upserts, deletions);
                const weekStart = getWeekStartDate(date);
                const transaction = createWeekSaveTransaction(confirmedShifts, shifts, weekStart);
                return getWeekPersistenceBlockingIssues(
                    state, transaction.shiftsToPersist, weekStart,
                ).length ? "draft" : "persist";
            },
            async (upserts, deletions) => {
                const shifts = applyDayPlanningChanges(state.shifts, upserts, deletions);
                const weekStart = getWeekStartDate(date);
                const transaction = createWeekSaveTransaction(confirmedShifts, shifts, weekStart);
                const blockingIssues = getWeekPersistenceBlockingIssues(
                    state, transaction.shiftsToPersist, weekStart,
                );
                if (blockingIssues.length) {
                    state = { ...state, shifts };
                    builderDirty = true;
                    workingScheduleFeedback = workingScheduleBlockedMessage(blockingIssues);
                    workingScheduleFeedbackWeekStart = weekStart;
                    weeklyGenerationFeedback = {
                        weekStart,
                        message: workingScheduleFeedback,
                    };
                    editorMode = null;
                    render();
                    return;
                }
                if (builderDirty || selectedWeekStart) {
                    state = { ...state, shifts };
                    builderDirty = true;
                    if (workingScheduleFeedbackWeekStart === weekStart) {
                        workingScheduleFeedback = null;
                        workingScheduleFeedbackWeekStart = null;
                    }
                    editorMode = { type: "add", date };
                    render();
                    return;
                }
                await applicationStore.replaceShifts(transaction.shiftsToPersist);
                state = { ...state, shifts };
                confirmedShifts = [...transaction.shiftsToPersist];
                builderDirty = transaction.hasRemainingChanges;
                if (workingScheduleFeedbackWeekStart === weekStart) {
                    workingScheduleFeedback = null;
                    workingScheduleFeedbackWeekStart = null;
                }
                editorMode = { type: "add", date };
                render();
            },
            () => { editorMode = null; render(); },
        );
    }

    function shiftDeletionRequiresDraft(shiftId: string): boolean {
        const shift = state.shifts.find(({ id }) => id === shiftId) ??
            confirmedShifts.find(({ id }) => id === shiftId);
        if (!shift) return false;
        const deletion = createShiftDeleteTransaction(confirmedShifts, state.shifts, shiftId);
        return getWeekPersistenceBlockingIssues(
            state, deletion.shiftsToPersist, getWeekStartDate(shift.date),
        ).length > 0;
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
    return {
        hasUnsavedChanges: () => builderDirty,
        confirmLeave: (trigger) => builderDirty
            ? confirmDiscardUnsavedChanges("Planner", trigger)
            : Promise.resolve(true),
    };
}

function persistenceMessage(error: unknown, fallback: string): string {
    return error instanceof Error ? error.message : fallback;
}

function defaultWeekStart(state: PlannerState): string {
    const now = new Date();
    const date = now.getFullYear() === state.selectedYear && now.getMonth() + 1 === state.selectedMonth
        ? `${state.selectedYear}-${String(state.selectedMonth).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
        : `${state.selectedYear}-${String(state.selectedMonth).padStart(2, "0")}-01`;
    return getWeekStartDate(date);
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
