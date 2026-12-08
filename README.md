# Focus Flow

Focus Flow is a website restriction and digital productivity project. The first milestone is a Chrome extension for managing blocked websites from a popup.

## Load the extension in Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select this project folder.
4. Click the Focus Flow toolbar icon and choose either an immediate block, a daily time limit, or a daily visit limit for a domain.
5. Approve the requested browser permissions. Open the site in a new tab to use the selected policy.

To remove it, return to `chrome://extensions` and select **Remove** on Focus Flow.

## Run the backend and dashboard

Requirements: Node.js 20.19+ or 22.12+, npm, and Docker Compose (`docker-compose` on older installs).

1. Start PostgreSQL from the project root: `docker-compose up -d db` (or `docker compose up -d db` with Compose v2).
2. In a terminal, enter `backend/` and copy `.env.example` to `.env`.
3. In `backend/`, run `npm install`, `npm run db:generate`, and `npm run db:migrate -- --name init`.
4. Start the API with `npm run dev` in the backend terminal. It runs at `http://localhost:3000`.
5. In another terminal, enter `frontend/`, run `npm install`, then `npm run dev`.
6. Open `http://localhost:5173`, create an account, and sign in.

The local PostgreSQL container uses development-only credentials from `docker-compose.yml`. Do not reuse them outside your local development environment. The API provides account registration, login, account lookup, extension sync, dashboard summaries, and a database health check. The Prisma schema contains models for website policies, schedules, usage, focus sessions, and achievements.

### Sync extension data

After updating the schema, run these from `backend/`:

```bash
npx prisma migrate deploy
npm run db:generate
```

Sign in on the dashboard to create an account. In the extension popup, open **Account sync**, use `http://localhost:3000`, enter the same account email and password, and choose **Connect account**. Approve the local API access prompt, then choose **Sync now**. The upload is manual and sends up to 30 days of website usage, up to 90 days of focus sessions, and the current policy snapshot. Refresh the dashboard to view the synced summary.

The dashboard shows website-time and completed-focus charts for the selected 7, 14, or 30 day range, compares totals with the previous range, and lists the most-used websites. Hourly usage and routine suggestions appear after the extension collects and syncs new activity; older daily totals are not backfilled into hours.

## Current scope

- Manifest V3 Chrome extension.
- Add and remove blocked domains from the extension popup.
- Save the domain list locally with Chrome storage and enforce it with dynamic rules.
- Request access only for domains the user adds.
- Track active website time locally and show today's top five sites in the popup.
- Set daily time limits for domains; Focus Flow blocks a site when its local usage reaches the limit and resets that limit at local midnight.
- Set daily visit limits; each full page load counts as one visit, and future loads are blocked after the allowance is reached.
- Schedule blocks by weekday and local time, including overnight windows.
- Run configurable focus and break timers that block a separate focus-site list only during focus sessions.
- Record completed and stopped focus sessions, set a daily completed-session goal, and track goal streaks.
- Unlock achievement badges for focus milestones and maintain lifetime completed-session and focus-time totals.
- Export website usage, visits, and focus sessions for the last seven local calendar days as CSV.
- Sync extension policies, website usage, and focus sessions with a PostgreSQL-backed account.
- View synced website-time and focus-session charts for the last 7, 14, or 30 days, with totals compared against the preceding period.
- Sync hourly activity and view local-time browsing trends with data-based routine suggestions.

Usage tracking reads the active tab's domain while a normal browser window is focused and the user is active. Visit counting observes completed page loads in tabs. It stores daily totals on this device and keeps the most recent 30 days. The extension requests the browser's tabs permission to read active website domains and page loads.

## Next milestone

Add configurable dashboard goals and alerts.
