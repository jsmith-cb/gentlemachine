import { describe, expect, it } from "vitest";
import {
    InvalidEmployeePortalRedirectError,
    validateEmployeePortalRedirect,
} from "./employeePortalRedirect";

const LOCAL_SUPABASE = "http://127.0.0.1:54321";

describe("Employee portal invitation redirects", () => {
    it.each([
        "http://localhost:5173/pricepocket_crew/my-schedule",
        "http://localhost:5174/pricepocket_crew/my-schedule",
        "http://127.0.0.1:5173/pricepocket_crew/my-schedule",
        "http://127.0.0.1:5174/pricepocket_crew/my-schedule",
    ])("accepts loopback development destinations independently of request Origin: %s", (redirect) => {
        expect(validateEmployeePortalRedirect(redirect, LOCAL_SUPABASE, undefined)).toBe(redirect);
        expect(validateEmployeePortalRedirect(redirect, "http://kong:8000", undefined)).toBe(redirect);
    });

    it.each([
        "http://evil.example/pricepocket_crew/my-schedule",
        "https://localhost:5173/pricepocket_crew/my-schedule",
        "http://localhost:5173/my-schedule",
        "http://localhost:5173/pricepocket_crew/my-schedule/",
        "http://localhost:5173/pricepocket_crew/my-schedule?next=evil",
        "http://localhost:5173/pricepocket_crew/my-schedule#token",
        "http://user:secret@localhost:5173/pricepocket_crew/my-schedule",
    ])("rejects unauthorized local redirect input: %s", (redirect) => {
        expect(() => validateEmployeePortalRedirect(redirect, LOCAL_SUPABASE, undefined))
            .toThrow(InvalidEmployeePortalRedirectError);
    });

    it("requires and enforces exact HTTPS destinations in production", () => {
        const redirect = "https://crew.example.com/pricepocket_crew/my-schedule";
        expect(validateEmployeePortalRedirect(
            redirect,
            "https://project.supabase.co",
            `${redirect},https://crew-staging.example.com/pricepocket_crew/my-schedule`,
        )).toBe(redirect);
        expect(() => validateEmployeePortalRedirect(
            "https://evil.example.com/pricepocket_crew/my-schedule",
            "https://project.supabase.co",
            redirect,
        )).toThrow(InvalidEmployeePortalRedirectError);
    });

    it("fails closed when production trusted destinations are missing", () => {
        expect(() => validateEmployeePortalRedirect(
            "https://crew.example.com/pricepocket_crew/my-schedule",
            "https://project.supabase.co",
            undefined,
        )).toThrow("EMPLOYEE_PORTAL_TRUSTED_REDIRECTS must define explicit production destinations.");
    });
});
