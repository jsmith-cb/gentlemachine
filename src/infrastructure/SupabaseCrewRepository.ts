import type { SupabaseClient } from "@supabase/supabase-js";
import type {
    CrewBusinessSettings,
    CrewRepository,
    CrewWorkspaceData,
} from "../repositories/CrewRepository";
import { CrewRepositoryError } from "../repositories/CrewRepository";
import { mapCanonicalWorkspaceRows } from "../repositories/crewRowMappers";
import {
    employeeToRow,
    settingsToRow,
    shiftToReplacementRow,
    vacationToRow,
    calendarEventToRow,
    operatingExceptionToRow,
} from "../repositories/crewRowWriters";
import type { BusinessCalendarEvent, BusinessOperatingException, Employee, Shift, VacationPeriod } from "../types/planning";
import { localTodayDateKey } from "../services/localDateService";

export class SupabaseCrewRepository implements CrewRepository {
    constructor(
        private readonly client: SupabaseClient,
        readonly businessId: string,
    ) {}

    async loadWorkspace(): Promise<CrewWorkspaceData> {
        try {
            const [business, employees, shifts, vacations, sicknesses, settings, calendarEvents, operatingExceptions, publicHolidayCredits] = await Promise.all([
                this.client.from("businesses")
                    .select("id, name")
                    .eq("id", this.businessId)
                    .maybeSingle(),
                this.client.from("employees")
                    .select("id, business_id, employee_number, status, first_name, last_name, email, telephone_number, weekly_target_minutes, allow_overtime, maximum_scheduled_minutes_per_day, max_days_per_week, availability")
                    .eq("business_id", this.businessId)
                    .order("created_at"),
                this.client.from("shifts")
                    .select("business_id, id, employee_id, shift_date, start_time, end_time")
                    .eq("business_id", this.businessId)
                    .order("shift_date")
                    .order("start_time")
                    .order("id"),
                this.client.from("vacations")
                    .select("id, business_id, employee_id, start_date, end_date")
                    .eq("business_id", this.businessId)
                    .order("start_date")
                    .order("id"),
                this.client.from("sick_reports")
                    .select("id, business_id, employee_id, start_date, end_date")
                    .eq("business_id", this.businessId).order("start_date").order("id"),
                this.client.from("business_settings")
                    .select("business_id, store_hours, soft_rules, minimum_scheduled_minutes_per_day, maximum_scheduled_minutes_per_day, break_policy")
                    .eq("business_id", this.businessId)
                    .maybeSingle(),
                this.client.from("business_calendar_events")
                    .select("id, business_id, event_date, name, classification")
                    .eq("business_id", this.businessId).order("event_date").order("name"),
                this.client.from("business_operating_exceptions")
                    .select("id, business_id, exception_date, operating_status, open_time, close_time")
                    .eq("business_id", this.businessId).order("exception_date"),
                this.client.from("employee_public_holiday_credits")
                    .select("id, business_id, employee_id, holiday_date, credit_minutes, confirmed_at, confirmed_by")
                    .eq("business_id", this.businessId).order("holiday_date").order("employee_id"),
            ]);

            assertQuerySucceeded(business.error, "load the business workspace");
            assertQuerySucceeded(employees.error, "load employees");
            assertQuerySucceeded(shifts.error, "load shifts");
            assertQuerySucceeded(vacations.error, "load vacations");
            assertQuerySucceeded(sicknesses.error, "load sickness");
            assertQuerySucceeded(settings.error, "load business settings");
            assertQuerySucceeded(calendarEvents.error, "load business calendar events");
            assertQuerySucceeded(operatingExceptions.error, "load business operating exceptions");
            assertQuerySucceeded(publicHolidayCredits.error, "load public holiday credits");
            if (!business.data) throw new CrewRepositoryError("The authorized business workspace could not be loaded.");
            if (!settings.data) {
                throw new CrewRepositoryError("The canonical workspace is incomplete because Business Settings are missing.");
            }

            return mapCanonicalWorkspaceRows(this.businessId, {
                business: business.data,
                employees: employees.data,
                shifts: shifts.data,
                vacations: vacations.data,
                sicknesses: sicknesses.data,
                settings: settings.data,
                calendarEvents: calendarEvents.data,
                operatingExceptions: operatingExceptions.data,
                publicHolidayCredits: publicHolidayCredits.data,
            });
        } catch (error) {
            throw asRepositoryError("Could not load the canonical Crew workspace.", error);
        }
    }

    async saveEmployee(employee: Employee): Promise<void> {
        const row = employeeToRow(this.businessId, employee);
        try {
            const { error } = await this.client.rpc("save_business_employee", {
                target_business_id: this.businessId,
                replacement_employee: row,
                applicable_from: localTodayDateKey(),
            });
            assertQuerySucceeded(error, "save the employee");
        } catch (error) {
            throw asRepositoryError("The employee could not be saved.", error);
        }
    }

    async saveVacation(vacation: VacationPeriod): Promise<void> {
        const row = vacationToRow(this.businessId, vacation);
        try {
            const { error } = await this.client.from("vacations")
                .upsert(row, { onConflict: "id" });
            assertQuerySucceeded(error, "save the vacation");
        } catch (error) {
            throw asRepositoryError("The vacation could not be saved.", error);
        }
    }

    async deleteVacation(vacationId: string): Promise<void> {
        if (!vacationId.trim()) throw new CrewRepositoryError("Cannot delete a vacation without an identity.");
        try {
            const { error } = await this.client.from("vacations")
                .delete()
                .eq("business_id", this.businessId)
                .eq("id", vacationId);
            assertQuerySucceeded(error, "delete the vacation");
        } catch (error) {
            throw asRepositoryError("The vacation could not be deleted.", error);
        }
    }

    async replaceShifts(shifts: readonly Shift[]): Promise<void> {
        const replacementShifts = shifts.map(shiftToReplacementRow);
        try {
            const { error } = await this.client.rpc("replace_business_shifts", {
                target_business_id: this.businessId,
                replacement_shifts: replacementShifts,
            });
            assertQuerySucceeded(error, "replace shifts");
        } catch (error) {
            throw asRepositoryError("The schedule could not be saved.", error);
        }
    }

    async saveBusinessSettings(settings: CrewBusinessSettings): Promise<void> {
        const row = settingsToRow(this.businessId, settings);
        try {
            const { error } = await this.client.from("business_settings")
                .upsert(row, { onConflict: "business_id" });
            assertQuerySucceeded(error, "save business settings");
        } catch (error) {
            throw asRepositoryError("Business Settings could not be saved.", error);
        }
    }


    async saveCalendarEvent(event: BusinessCalendarEvent): Promise<void> {
        const { error } = await this.client.from("business_calendar_events")
            .upsert(calendarEventToRow(this.businessId, event), { onConflict: "id" });
        assertQuerySucceeded(error, "save the business calendar event");
    }

    async deleteCalendarEvent(eventId: string): Promise<void> {
        const { error } = await this.client.rpc("delete_business_calendar_event", {
            target_business_id: this.businessId, target_event_id: eventId,
            remove_final_holiday_applicability: false,
        });
        assertQuerySucceeded(error, "delete the business calendar event");
    }

    async deleteCalendarEventAndApplicability(eventId: string): Promise<void> {
        const { error } = await this.client.rpc("delete_business_calendar_event", {
            target_business_id: this.businessId, target_event_id: eventId,
            remove_final_holiday_applicability: true,
        });
        assertQuerySucceeded(error, "delete the business calendar event and holiday resolutions");
    }

    async savePublicHolidayCreditResolutions(
        date: string,
        resolutions: readonly { employeeId: string; creditMinutes: number | null }[],
    ): Promise<void> {
        const { error } = await this.client.rpc("save_public_holiday_credit_resolutions", {
            target_business_id: this.businessId, target_date: date, resolutions,
        });
        assertQuerySucceeded(error, "save public holiday credit resolutions");
    }

    async saveOperatingException(exception: BusinessOperatingException): Promise<void> {
        const { error } = await this.client.from("business_operating_exceptions")
            .upsert(operatingExceptionToRow(this.businessId, exception), { onConflict: "id" });
        assertQuerySucceeded(error, "save the business operating exception");
    }

    async deleteOperatingException(exceptionId: string): Promise<void> {
        const { error } = await this.client.from("business_operating_exceptions").delete()
            .eq("business_id", this.businessId).eq("id", exceptionId);
        assertQuerySucceeded(error, "delete the business operating exception");
    }
}

function assertQuerySucceeded(error: { message: string } | null, operation: string): void {
    if (error) throw new CrewRepositoryError(`Supabase could not ${operation}: ${error.message}`);
}

function asRepositoryError(message: string, error: unknown): CrewRepositoryError {
    return error instanceof CrewRepositoryError
        ? error
        : new CrewRepositoryError(message, { cause: error });
}
