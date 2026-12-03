import { describe, expect, it } from "vitest";
import { shouldKeepMountedWorkspaceDuringAuthTransition } from "./workspaceSession";

describe("authenticated workspace session transitions", () => {
    it("keeps the mounted workspace during a same-session loading refresh", () => {
        expect(shouldKeepMountedWorkspaceDuringAuthTransition(
            { status: "loading", message: "Opening your workspace…" }, true, true,
        )).toBe(true);
    });

    it("does not hide initial loading or retain a workspace after authorization resolves", () => {
        expect(shouldKeepMountedWorkspaceDuringAuthTransition(
            { status: "loading", message: "Checking your session…" }, false, false,
        )).toBe(false);
        expect(shouldKeepMountedWorkspaceDuringAuthTransition(
            { status: "signed-out" }, true, true,
        )).toBe(false);
    });
});
