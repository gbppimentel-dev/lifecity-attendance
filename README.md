# LifeCity Attendance

A church attendance app for LifeCity Church of Christ. It keeps member records, service schedules, and attendance in one place, with personal QR codes for check-in.

[Open the app](https://lifecity-attendance.vercel.app/)

## Screenshots & Previews

Actual local app captures using the isolated portfolio demo. All people, services and attendance figures shown are fictional. Click an image to view it at full size.

<table>
<tr><td valign="top"><a href="docs/images/dashboard-preview.jpg"><img src="docs/images/dashboard-preview.jpg" width="440" alt="LifeCity demo dashboard with attendance totals and recent gatherings"></a><br><b>Dashboard</b></td><td valign="top"><a href="docs/images/members-preview.jpg"><img src="docs/images/members-preview.jpg" width="440" alt="LifeCity member directory with filters and management controls"></a><br><b>Member Directory</b></td></tr>
<tr><td valign="top"><a href="docs/images/services-preview.jpg"><img src="docs/images/services-preview.jpg" width="440" alt="LifeCity service scheduling and check-in setup"></a><br><b>Service Setup</b></td></tr>
</table>

## Features

- Member directory with churches, ministries, private notes, and CSV import/export.
- Service schedules, public listings, QR scanning, manual check-in, and kiosk mode.
- Attendance reports with saved historical details, CSV exports, and removal with Undo.
- Personal member profiles, QR/ID downloads, attendance history, and profile requests.
- Owner controls for accounts, access, appearance, activity history, and feedback tickets.
- Life Coach assignments, daily devotion completion, bulk updates for assigned members, and devotional progress summaries.
- Responsive desktop and phone layouts with Google sign-in through Supabase.

Guests browse public services. Members see their own linked profile and history. Admins manage members, services, and attendance; the Owner also manages accounts and settings.

## Run Locally

Use Node.js 24 and npm. Install dependencies with `npm ci`, then copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Use a public publishable/anon key, never a service-role key.

```sh
npm run dev
```

Enable Google sign-in in Supabase and allow the local URL printed by Vite as an authentication redirect. A new backend needs the deployed functions, policies, and triggers described in [the backend contract](docs/backend-contract.md); the tracked SQL contains only targeted Undo updates.

For the isolated portfolio demo, set `VITE_APP_MODE=demo`. It uses fictional data held in the browser tab and does not connect to Supabase.

## Checks

```sh
npm run format:check
npm test
npm run build
```

Use `npm run format` to apply formatting and `npm run preview` to preview a production build. Camera access, Google sign-in, and downloads also need testing on the intended devices.

## Stack

React, TypeScript, Vite, Supabase, and Vercel. QR scanning uses html5-qrcode; QR images use qrcode.react. Papa Parse handles CSV files, Lucide supplies icons, and Motion/GSAP handle animations.

The app needs an internet connection. Service times use Asia/Manila. See [contributing](CONTRIBUTING.md) for development conventions and [credits](docs/credits.md) for third-party sources. No project license has been selected.

## Repository Guide

| Path | Purpose |
| --- | --- |
| [src/](src/) | React application and shared UI |
| [supabase/](supabase/) | Tracked backend changes |
| [docs/backend-contract.md](docs/backend-contract.md) | Required external backend contract |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Development and contribution workflow |
| [docs/credits.md](docs/credits.md) | Attribution and credits |
