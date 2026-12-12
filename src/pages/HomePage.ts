export type HomeDestination = "schedule" | "planner" | "team" | "settings";

interface HomePageOptions {
    readonly businessName: string;
    readonly onNavigate: (destination: HomeDestination) => void;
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

export function homePageMarkup(businessName: string): string {
    return `
        <section class="home-workspace">
            <header class="home-workspace__heading">
                <p class="section-label">Crew workspace</p>
                <h2>Home</h2>
                <p>
                    Welcome to ${escapeHtml(businessName)}. View the team schedule,
                    plan upcoming shifts, and keep employee information current.
                </p>
            </header>

            <div class="home-workspace__links" aria-label="Crew workspace sections">
                ${homeLink("schedule", "Schedule", "View the team schedule and export it for your crew.")}
                ${homeLink("planner", "Planner", "Build, review, and adjust upcoming shifts.")}
                ${homeLink("team", "Team", "Manage employees, availability, and absences.")}
                ${homeLink("settings", "Settings", "Configure store hours and scheduling policies.")}
            </div>
        </section>
    `;
}

function homeLink(
    destination: HomeDestination,
    title: string,
    description: string,
): string {
    return `
        <button
            class="home-workspace__link"
            type="button"
            data-home-destination="${destination}"
        >
            <span>
                <strong>${title}</strong>
                <small>${description}</small>
            </span>
            <span class="home-workspace__arrow" aria-hidden="true">→</span>
        </button>
    `;
}

export function renderHomePage(
    container: HTMLElement,
    options: HomePageOptions,
): void {
    container.innerHTML = homePageMarkup(options.businessName);
    container.querySelectorAll<HTMLButtonElement>("[data-home-destination]")
        .forEach((button) => {
            button.addEventListener("click", () => {
                const destination = button.dataset.homeDestination as HomeDestination | undefined;
                if (destination) options.onNavigate(destination);
            });
        });
}
