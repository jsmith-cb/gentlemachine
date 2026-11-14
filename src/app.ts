import {
    renderPlannerPage,
} from "./pages/PlannerPage";

import {
    renderEmployeePlanningPage,
} from "./pages/EmployeePlanningPage";

import {
    renderSchedulePage,
} from "./pages/SchedulePage";

import {
    renderSettingsPage,
} from "./pages/SettingsPage";

import {
    bindSidebar,
    createSidebar,
} from "./components/Sidebar";

import logoIcon from "./assets/pricepocket_logo_icon.png";
import type { PageChangeGuard } from "./components/UnsavedChanges";
import type { AuthenticatedManager } from "./auth/ManagerAuthController";
import type { CrewApplicationStore } from "./state/CrewApplicationStore";
import type { EmployeeAccessRepository } from "./repositories/EmployeeAccessRepository";
import type { ManagerTimeOffRequestRepository } from "./repositories/TimeOffRequestRepository";
import type { ManagerSickReportRepository } from "./repositories/SickReportRepository";

export interface AppOptions {
    readonly manager: AuthenticatedManager;
    readonly onSignOut: () => Promise<void>;
    readonly store: CrewApplicationStore;
    readonly employeeAccessRepository: EmployeeAccessRepository;
    readonly timeOffRequestRepository: ManagerTimeOffRequestRepository;
    readonly sickReportRepository: ManagerSickReportRepository;
}

type ManagerPage = "schedule" | "planner" | "team" | "settings";

const ACTIVE_MANAGER_PAGE_KEY = "pp-crew:active-manager-page";

function readActiveManagerPage(): ManagerPage {
    try {
        const page = window.sessionStorage.getItem(ACTIVE_MANAGER_PAGE_KEY);
        if (page === "planner" || page === "team" || page === "settings" || page === "schedule") return page;
    } catch {
        // Session storage is a convenience only; Schedule remains the safe default.
    }
    return "schedule";
}

function rememberActiveManagerPage(page: ManagerPage): void {
    try {
        window.sessionStorage.setItem(ACTIVE_MANAGER_PAGE_KEY, page);
    } catch {
        // Navigation remains functional when storage is unavailable.
    }
}

export function renderApp(
    root: HTMLElement,
    options: AppOptions,
): void {
    root.innerHTML = "";

    const shell = document.createElement("div");
    shell.className = "app-shell";

    const {
        sidebar,
        overlay: sidebarOverlay,
    } = createSidebar(options);

    const header = document.createElement("header");
    header.className = "app-header";

    header.innerHTML = `
        <div class="app-header-top">
            <button
                id="hamburger-button"
                class="hamburger-button"
                type="button"
                aria-label="Open menu"
                aria-controls="app-sidebar"
                aria-expanded="false"
            >
                ☰
            </button>

            <img
                class="app-header-logo"
                src="${logoIcon}"
                alt=""
            >

            <div>
                <p class="app-eyebrow">
                    PricePocket
                </p>

                <h1>
                    CREW
                </h1>
            </div>
        </div>
    `;

    const pageContent = document.createElement("main");
    pageContent.id = "page-content";

    shell.appendChild(sidebar);
    shell.appendChild(sidebarOverlay);
    shell.appendChild(header);
    shell.appendChild(pageContent);

    root.appendChild(shell);

    const hamburgerButton = header.querySelector<HTMLButtonElement>(
        "#hamburger-button",
    );

    if (!hamburgerButton) {
        throw new Error("Hamburger button not found");
    }

    const sidebarController = bindSidebar({
        sidebar,
        overlay: sidebarOverlay,
        trigger: hamburgerButton,
    });

    attachNavigationListeners(
        sidebar,
        pageContent,
        () => sidebarController.close(),
        options.store,
        options.employeeAccessRepository,
        options.timeOffRequestRepository,
        options.sickReportRepository,
        readActiveManagerPage(),
    );
}

function attachNavigationListeners(
    sidebar: HTMLElement,
    pageContent: HTMLElement,
    closeSidebar: () => void,
    store: CrewApplicationStore,
    employeeAccessRepository: EmployeeAccessRepository,
    timeOffRequestRepository: ManagerTimeOffRequestRepository,
    sickReportRepository: ManagerSickReportRepository,
    initialPage: ManagerPage,
): void {
    let activeChangeGuard: PageChangeGuard | null = null;
    const sidebarPlannerButton = sidebar.querySelector<HTMLButtonElement>(
        "#sidebar-planner-button",
    );

    const sidebarScheduleButton = sidebar.querySelector<HTMLButtonElement>(
        "#sidebar-schedule-button",
    );

    const sidebarEmployeePlanningButton = sidebar.querySelector<HTMLButtonElement>(
        "#sidebar-employee-planning-button",
    );

    const sidebarSettingsButton = sidebar.querySelector<HTMLButtonElement>(
        "#sidebar-settings-button",
    );

    if (
        !sidebarScheduleButton ||
        !sidebarPlannerButton ||
        !sidebarEmployeePlanningButton ||
        !sidebarSettingsButton
    ) {
        throw new Error("Sidebar navigation button not found");
    }

    const setActive = (active: HTMLButtonElement): void => {
        for (const button of [
            sidebarScheduleButton,
            sidebarPlannerButton,
            sidebarEmployeePlanningButton,
            sidebarSettingsButton,
        ]) {
            button.classList.toggle("active", button === active);
        }
    };

    const navigate = async (
        page: ManagerPage,
        active: HTMLButtonElement,
        render: () => PageChangeGuard | void,
    ): Promise<void> => {
        if (activeChangeGuard?.hasUnsavedChanges() &&
            !await activeChangeGuard.confirmLeave(active)) {
            closeSidebar();
            return;
        }
        setActive(active);
        closeSidebar();
        activeChangeGuard = render() ?? null;
        rememberActiveManagerPage(page);
    };

    window.addEventListener("beforeunload", (event) => {
        if (!activeChangeGuard?.hasUnsavedChanges()) return;
        event.preventDefault();
        event.returnValue = "";
    });

    sidebarScheduleButton.addEventListener(
        "click",
        () => void navigate("schedule", sidebarScheduleButton, () => renderSchedulePage(pageContent, store)),
    );

    sidebarPlannerButton.addEventListener(
        "click",
        () => void navigate("planner", sidebarPlannerButton, () => renderPlannerPage(pageContent, store)),
    );

    sidebarEmployeePlanningButton.addEventListener(
        "click",
        () => void navigate("team", sidebarEmployeePlanningButton, () => renderEmployeePlanningPage(
            pageContent, store, employeeAccessRepository, timeOffRequestRepository, sickReportRepository,
        )),
    );

    sidebarSettingsButton.addEventListener(
        "click",
        () => void navigate("settings", sidebarSettingsButton, () => renderSettingsPage(pageContent, store)),
    );

    const initialDestination: Record<ManagerPage, {
        button: HTMLButtonElement;
        render: () => PageChangeGuard | void;
    }> = {
        schedule: {
            button: sidebarScheduleButton,
            render: () => renderSchedulePage(pageContent, store),
        },
        planner: {
            button: sidebarPlannerButton,
            render: () => renderPlannerPage(pageContent, store),
        },
        team: {
            button: sidebarEmployeePlanningButton,
            render: () => renderEmployeePlanningPage(
                pageContent, store, employeeAccessRepository, timeOffRequestRepository, sickReportRepository,
            ),
        },
        settings: {
            button: sidebarSettingsButton,
            render: () => renderSettingsPage(pageContent, store),
        },
    };
    const initial = initialDestination[initialPage];
    setActive(initial.button);
    activeChangeGuard = initial.render() ?? null;
}
