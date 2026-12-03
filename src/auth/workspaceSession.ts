import type { ManagerAuthState } from "./ManagerAuthController";

export function shouldKeepMountedWorkspaceDuringAuthTransition(
    state: ManagerAuthState,
    hasActiveStore: boolean,
    hasActiveManager: boolean,
): boolean {
    return state.status === "loading" && hasActiveStore && hasActiveManager;
}
