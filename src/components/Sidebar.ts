import logoIcon from "../assets/pricepocket_logo_icon.png";
import {
    getThemePreference,
    setThemePreference,
    type ThemePreference,
} from "../theme/Theme";
import type { AuthenticatedManager } from "../auth/ManagerAuthController";

export interface SidebarElements {
    readonly sidebar: HTMLElement;
    readonly overlay: HTMLButtonElement;
}

interface BindSidebarOptions extends SidebarElements {
    readonly trigger: HTMLButtonElement;
}

export interface SidebarOptions {
    readonly manager: AuthenticatedManager;
    readonly onSignOut: () => Promise<void>;
}

export interface SidebarController {
    close(restoreFocus?: boolean): void;
}

export function createSidebar(options: SidebarOptions): SidebarElements {
    const sidebar = document.createElement("aside");
    sidebar.className = "sidebar";
    sidebar.id = "app-sidebar";
    sidebar.innerHTML = `
        <button
            class="sidebar-close-button"
            type="button"
            aria-label="Close navigation"
        >
            <span aria-hidden="true">×</span>
        </button>

        <div class="sidebar-logo">
            <img
                class="sidebar-logo-image"
                src="${logoIcon}"
                alt=""
            >
            <span class="sidebar-logo-text">
                <h2>PricePocket</h2>
                <span>CREW</span>
            </span>
        </div>

        <div class="sidebar-primary">
            <button
                class="sidebar-button active"
                id="sidebar-home-button"
                type="button"
                aria-current="page"
            >
                Home
            </button>
        </div>

        <nav class="sidebar-nav" aria-label="Pages">
            <div class="sidebar-divider" aria-hidden="true"></div>

            <button
                class="sidebar-button"
                id="sidebar-schedule-button"
                type="button"
            >
                Schedule
            </button>

            <div class="sidebar-divider" aria-hidden="true"></div>

            <button
                class="sidebar-button"
                id="sidebar-planner-button"
                type="button"
            >
                Planner
            </button>

            <button
                class="sidebar-button"
                id="sidebar-employee-planning-button"
                type="button"
            >
                Team
            </button>

            <button
                class="sidebar-button"
                id="sidebar-settings-button"
                type="button"
            >
                Settings
            </button>

            <div class="sidebar-divider" aria-hidden="true"></div>

            <button
                class="sidebar-button sidebar-button--unavailable"
                type="button"
                disabled
                title="Help is not available in Crew yet"
            >
                Help
            </button>
        </nav>

        <footer class="sidebar-footer">
            <div class="sidebar-account">
                <span>Workspace</span>
                <strong>${escapeHtml(options.manager.businessName)}</strong>
                <small>${escapeHtml(options.manager.email)}</small>
                <button type="button" id="sidebar-sign-out">Sign out</button>
            </div>

            <label class="theme-selector">
                <span>Theme</span>
                <select aria-label="Application theme">
                    ${themeOption("system", "System")}
                    ${themeOption("light", "Light")}
                    ${themeOption("dark", "Dark")}
                </select>
            </label>

            <span class="sidebar-version">v0.1.0</span>
        </footer>
    `;

    const overlay = document.createElement("button");
    overlay.className = "sidebar-overlay";
    overlay.type = "button";
    overlay.setAttribute("aria-label", "Close navigation");

    sidebar.querySelector<HTMLButtonElement>("#sidebar-sign-out")
        ?.addEventListener("click", () => void options.onSignOut());

    return {
        sidebar,
        overlay,
    };
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>'"]/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "'": "&#39;",
        '"': "&quot;",
    })[character] ?? character);
}

function themeOption(value: ThemePreference, label: string): string {
    return `
        <option value="${value}" ${getThemePreference() === value ? "selected" : ""}>
            ${label}
        </option>
    `;
}

export function bindSidebar({
    sidebar,
    overlay,
    trigger,
}: BindSidebarOptions): SidebarController {
    const closeButton = sidebar.querySelector<HTMLButtonElement>(
        ".sidebar-close-button",
    );

    if (!closeButton) {
        throw new Error("Sidebar close button not found.");
    }

    const setOpen = (
        open: boolean,
        restoreFocus = false,
    ): void => {
        sidebar.classList.toggle("open", open);
        overlay.classList.toggle("active", open);
        document.body.classList.toggle("sidebar-open", open);
        trigger.setAttribute("aria-expanded", String(open));
        trigger.setAttribute(
            "aria-label",
            open ? "Close menu" : "Open menu",
        );

        if (open) {
            closeButton.focus();
        } else if (restoreFocus) {
            trigger.focus();
        }
    };

    const focusableNavigation = (): HTMLElement[] => Array.from(
        sidebar.querySelectorAll<HTMLElement>(
            'button:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
    ).filter(element => element.offsetParent !== null);

    const close = (restoreFocus = false): void => {
        setOpen(false, restoreFocus);
    };

    trigger.addEventListener("click", () => {
        setOpen(!sidebar.classList.contains("open"), true);
    });
    closeButton.addEventListener("click", () => close(true));
    overlay.addEventListener("click", () => close(true));
    document.addEventListener("keydown", (event) => {
        if (event.key === "Tab" && sidebar.classList.contains("open")) {
            const focusable = focusableNavigation();
            const first = focusable[0];
            const last = focusable.at(-1);

            if (!first || !last) return;
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
            return;
        }
        if (event.key === "Escape" && sidebar.classList.contains("open")) {
            event.preventDefault();
            close(true);
        }
    });
    window.addEventListener("resize", () => {
        if (window.innerWidth > 1290) close();
    });

    sidebar.querySelector<HTMLSelectElement>(".theme-selector select")
        ?.addEventListener("change", (event) => {
            setThemePreference(
                (event.currentTarget as HTMLSelectElement).value as ThemePreference,
            );
        });

    return { close };
}
