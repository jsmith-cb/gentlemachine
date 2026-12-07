const EMPLOYEE_PORTAL_PATH = "/pricepocket_crew/my-schedule";

export class InvalidEmployeePortalRedirectError extends Error {}

export function validateEmployeePortalRedirect(
    value: unknown,
    supabaseUrl: string,
    trustedProductionRedirects: string | undefined,
): string {
    if (typeof value !== "string") throw invalidRedirect();

    let redirect: URL;
    let backend: URL;
    try {
        redirect = new URL(value);
        backend = new URL(supabaseUrl);
    } catch {
        throw invalidRedirect();
    }

    if ((redirect.protocol !== "http:" && redirect.protocol !== "https:") ||
        redirect.username || redirect.password || redirect.search || redirect.hash ||
        redirect.pathname !== EMPLOYEE_PORTAL_PATH) {
        throw invalidRedirect();
    }

    if (isLocalSupabaseBackend(backend)) {
        if (redirect.protocol !== "http:" || !isLoopbackHost(redirect.hostname)) {
            throw invalidRedirect();
        }
        return redirect.toString();
    }

    const trusted = parseTrustedProductionRedirects(trustedProductionRedirects);
    if (!trusted.has(redirect.toString())) throw invalidRedirect();
    return redirect.toString();
}

function parseTrustedProductionRedirects(value: string | undefined): Set<string> {
    if (!value?.trim()) {
        throw new Error("EMPLOYEE_PORTAL_TRUSTED_REDIRECTS must define explicit production destinations.");
    }
    const destinations = new Set<string>();
    for (const candidate of value.split(",").map((entry) => entry.trim()).filter(Boolean)) {
        const parsed = new URL(candidate);
        if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash ||
            parsed.pathname !== EMPLOYEE_PORTAL_PATH) {
            throw new Error("EMPLOYEE_PORTAL_TRUSTED_REDIRECTS contains an invalid destination.");
        }
        destinations.add(parsed.toString());
    }
    if (!destinations.size) {
        throw new Error("EMPLOYEE_PORTAL_TRUSTED_REDIRECTS must define explicit production destinations.");
    }
    return destinations;
}

function isLoopbackHost(hostname: string): boolean {
    return hostname === "localhost" || hostname === "127.0.0.1";
}

function isLocalSupabaseBackend(url: URL): boolean {
    return url.protocol === "http:" && (isLoopbackHost(url.hostname) || url.hostname === "kong");
}

function invalidRedirect(): InvalidEmployeePortalRedirectError {
    return new InvalidEmployeePortalRedirectError("The employee portal redirect is not authorized.");
}
