import { describe, expect, it } from "vitest";
import { buildAuthenticationRedirectUrl } from "./authRedirectUrl";

describe("authentication redirect URLs", () => {
    it.each([
        "http://localhost:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:5174",
    ])("preserves the live development origin for manager and employee flows: %s", (origin) => {
        expect(buildAuthenticationRedirectUrl(origin, "/pricepocket_crew/", "manager"))
            .toBe(`${origin}/pricepocket_crew/`);
        expect(buildAuthenticationRedirectUrl(origin, "/pricepocket_crew/", "employee"))
            .toBe(`${origin}/pricepocket_crew/my-schedule`);
    });

    it("normalizes the configured application base path", () => {
        expect(buildAuthenticationRedirectUrl("https://crew.example.com", "crew", "manager"))
            .toBe("https://crew.example.com/crew/");
        expect(buildAuthenticationRedirectUrl("https://crew.example.com", "/", "employee"))
            .toBe("https://crew.example.com/my-schedule");
    });

    it.each([
        "https://crew.example.com/path",
        "ftp://crew.example.com",
        "https://user:secret@crew.example.com",
        "https://evil.example.com@crew.example.com",
    ])("rejects values that are not a browser HTTP(S) origin: %s", (origin) => {
        expect(() => buildAuthenticationRedirectUrl(origin, "/pricepocket_crew/", "manager")).toThrow(
            "Authentication redirects require a valid HTTP(S) browser origin.",
        );
    });
});
