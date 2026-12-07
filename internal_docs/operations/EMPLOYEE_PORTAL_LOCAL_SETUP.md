# Employee Portal Local Setup and Verification

## Redirect configuration

Manager magic links, Employee magic links, and Employee invitations derive their destination from
the browser's current origin and Crew's configured Vite base path. The trusted provisioning function
independently permits HTTP loopback destinations on variable ports only when connected to local
Supabase. Outside local Supabase, `EMPLOYEE_PORTAL_TRUSTED_REDIRECTS` must contain the exact HTTPS
Employee portal destinations permitted by that deployment.

Local Supabase permits the tracked `localhost` and `127.0.0.1` development patterns in
`supabase/config.toml`. Hosted environments must configure exact production Manager and Employee
redirect URLs in Supabase Auth; do not use the local wildcard patterns in production.

Never commit service-role credentials or place them in Vite browser configuration.

For deployment, add the portal URL to Supabase Auth redirect URLs and configure the host to rewrite
`/pricepocket_crew/my-schedule` to Vite's `index.html` while preserving the URL.

## Local verification

1. Start Docker Desktop, local Supabase, and the Vite development server.
2. Serve `enable-employee-access` using `supabase/functions/.env.local`.
3. Sign into the manager application.
4. Create an active Employee with a unique email and enable portal access.
5. Create and save a Shift for that Employee.
6. Open Mailpit at `http://127.0.0.1:54324`, then open the invitation in an independent session.
7. Confirm `/pricepocket_crew/my-schedule` displays only that Employee's canonical shifts.
8. Submit a Time-Off Request; confirm Pending in the portal, then approve or decline in Team.
9. For approval, confirm canonical Vacation appears and the portal status updates after refetch.
10. Submit a Sick Report; confirm it is immediately treated as canonical absence in Planner.
11. Acknowledge it in Team and confirm the Employee sees Acknowledged after refetch.
12. Disable portal access and confirm the next portal operation shows access unavailable.
