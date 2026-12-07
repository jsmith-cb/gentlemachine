export type AuthenticationSurface = "manager" | "employee";

export function buildAuthenticationRedirectUrl(
    origin: string,
    applicationBasePath: string,
    surface: AuthenticationSurface,
): string {
    const parsedOrigin = new URL(origin);
    if ((parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") ||
        parsedOrigin.origin !== origin || parsedOrigin.username || parsedOrigin.password) {
        throw new Error("Authentication redirects require a valid HTTP(S) browser origin.");
    }
    const baseSegments = applicationBasePath.split("/").filter(Boolean);
    const normalizedBasePath = baseSegments.length ? `/${baseSegments.join("/")}/` : "/";
    const applicationUrl = new URL(normalizedBasePath, parsedOrigin.origin);
    return surface === "employee"
        ? new URL("my-schedule", applicationUrl).toString()
        : applicationUrl.toString();
}
