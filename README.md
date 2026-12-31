# Dentist System

A practice management app I'm designing and building on my own for a friend who runs a dental practice. Their patient records, appointments and billing notes currently live on paper, and the goal is to move them into a clear, easy-to-use interface that the whole practice can rely on. The interface is in Spanish.

**Status:** still under construction, roughly halfway. The appointments page is next.

<table>
  <tr>
    <td width="33%"><img src="screenshots/welcome.png" alt="Welcome screen" /><br /><sub>Welcome screen after login</sub></td>
    <td width="33%"><img src="screenshots/calendar.png" alt="Calendar, month view" /><br /><sub>Calendar, month view</sub></td>
    <td width="33%"><img src="screenshots/patient-record.png" alt="Patient record" /><br /><sub>Patient record (Ficha Clínica)</sub></td>
  </tr>
</table>

## What it does

- **Login.** Staff sign in through Supabase Auth, and every page redirects to the login screen when there's no active session.
- **Calendar.** Schedule appointments and other events in month, week and agenda views, including repeating ones, with editable categories.
- **Patient record (Ficha Clínica).** Search for, add, edit and delete patients in one place: personal and contact details and notes, with changes saved to the database, plus billing totals and balance. Age is calculated from the date of birth instead of being stored. The odontogram (tooth chart) is an early demo that doesn't save yet.
- **Appointments (Citas).** A per-patient appointments page, not built yet.

## How it's built

React frontend and Express API, both backed by the same Supabase PostgreSQL database.

- **Two data paths.** The frontend talks to Supabase directly for authentication, and to the Express API for patient data, which runs parameterized SQL through `pg`.
- **A light list for search, full records on demand.** The app loads a minimal patient list (ID, name and phone numbers) to power the search box, and shares it with every page through React Router's outlet context. A patient's full record is only fetched when you select them, and newly added patients are added to the list without reloading it. This keeps the app responsive as the number of patients grows.

**Tech:** React 19, React Router 7, Supabase (Auth and PostgreSQL), Express 5, Node.js, `pg`.

Built for the practice's private use, so it isn't publicly deployed. The repo is here to showcase the code.
