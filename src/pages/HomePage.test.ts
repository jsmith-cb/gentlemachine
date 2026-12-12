import { describe, expect, it } from "vitest";
import { homePageMarkup } from "./HomePage";

describe("Crew home page", () => {
    it("renders the workspace destinations and escapes the business name", () => {
        const html = homePageMarkup('A&B <Crew>');

        expect(html).toContain("Welcome to A&amp;B &lt;Crew&gt;");
        expect(html).toContain('data-home-destination="schedule"');
        expect(html).toContain('data-home-destination="planner"');
        expect(html).toContain('data-home-destination="team"');
        expect(html).toContain('data-home-destination="settings"');
    });
});
