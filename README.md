# HackHub — Hackathon Management System

A full-stack platform for running hackathons end to end: organizers create and manage events,
participants join and submit projects, judges score them against a shared rubric, mentors guide
teams, and everyone gets a live leaderboard, reports, and AI assistance along the way.

**Stack:** React (Vite) · Express · MongoDB (Mongoose) · JWT auth · Google Gemini (AI features)

---

## Features

**Organizer tools**
- Create, edit, and delete hackathons (dates, theme, location, team size, rewards). **Deleting never
  destroys anything** — the hackathon is moved to the archive (marked "Deleted") with its teams,
  submissions and scores intact, and can be restored from *Manage Hackathons → Archived*
- Set a submission deadline and a multi-step event timeline, separate from the event's start/end dates
- Publish announcements per hackathon (or to every active hackathon in a category), with one-click
  share buttons for X / Facebook / Instagram
- **Announcements double as ads:** attach a link to *another hackathon on HackHub* or to an *external
  page*, plus optional button text. Readers see a highlighted "Ad" card with a call-to-action button
  on the hackathon page. Ads that point at a hackathon which has since been archived are hidden
  automatically
- Assign judges (multiple) and a mentor to each hackathon
- Define a single, shared scoring rubric (criteria + weights) used by every judge on every hackathon
- Performance Reports: platform-wide stats and a per-hackathon breakdown (teams, participants,
  average/highest/lowest score, judging progress, feedback sentiment)

**Admin tools**
- **Manage Categories:** categories are no longer a fixed list. Admins add, rename and delete them
  (renaming updates every hackathon, announcement and organizer using it; a category still used by a
  hackathon can't be deleted). New categories are immediately available in the sign-up form, in
  organizer assignment, and when creating hackathons
- **Users Summary:** users by role and status, sign-ups this week/month, pending applications,
  participant engagement (joined / submitted), judges and mentors without an assignment, and
  categories that have no active organizer. Printable; a compact version sits on the admin dashboard
- Approve/reject professional accounts, block/activate/delete users, assign categories to organizers

**Participant tools**
- Browse and join hackathons (up to 2 *active* hackathons at a time — archived ones don't count),
  submit a project (title, description, GitHub link, demo link, file upload)
- Edit a submission any time before its deadline
- Team Matching: ranked list of other joined participants based on shared interests and
  complementary skills, with an in-app "invite to team" notification
- Discussion Board per hackathon (open thread + replies between participants, mentors, and organizers)
- Event Feedback: star rating + comment per hackathon, with automatic sentiment tagging
- Mentor Q&A: ask a question, get an AI-generated mentor-style answer

**Judges & mentors**
- Judge Dashboard: submissions assigned to you, score against the shared rubric
- Mentor Dashboard: hackathons you've been assigned to mentor, jump straight to that hackathon's Q&A

**Platform-wide**
- Single combined Leaderboard across all hackathons (judged submissions only)
- HackHub Assistant: a floating FAQ chatbot (on every page) that answers questions about using the
  platform itself — separate from the per-hackathon Mentor Q&A
- Role-based accounts (participant / mentor / judge / organizer / admin) with JWT-protected write routes

---

## Project structure

```
HackHub_v3/
├── client/            React + Vite frontend
│   └── src/
│       ├── components/  One file per page/feature
│       └── lib/          store.js (data + API calls), auth.js, api.js, notifications.js
└── server/            Express + MongoDB backend
    ├── models/          One Mongoose schema per collection
    ├── ai.js            Local rule-based fallback answer generator
    └── index.js         All API routes
```

---

## Setup

You need **two terminals** running at the same time — one for the backend, one for the frontend.

### 1. Backend

```
cd server
npm install
npm run dev
```

Runs on `http://localhost:5000`. Requires `server/.env` (see below).

### 2. Frontend

```
cd client
npm install
npm run dev
```

Runs on `http://localhost:5173`. The Vite dev server proxies `/api/*` requests to the backend
automatically — no extra config needed.

---

## Environment variables (`server/.env`)

```
MONGO_URI=your-mongodb-connection-string
JWT_SECRET=a-long-random-string          # used to sign login tokens — do not leave as a placeholder
PORT=5000

EMAIL_USER=your-email@gmail.com          # used for password-reset emails
EMAIL_PASS=your-gmail-app-password

# AI features (Mentor Q&A, HackHub Assistant chatbot, feedback sentiment).
# Add ONE of these — Gemini's free tier needs no billing setup and is the easiest to start with.
GEMINI_API_KEY=
ANTHROPIC_API_KEY=
OPENAI_API_KEY=
```

If none of the AI keys are set, the app doesn't break — Mentor Q&A and the chatbot fall back to a
local rule-based answer generator (`server/ai.js`), and feedback sentiment falls back to a small
keyword classifier.

---

## API reference

All routes are prefixed `/api`. Routes marked 🔒 require a valid JWT (`Authorization: Bearer <token>`,
obtained from `/api/login`); 🔒👑 additionally requires the `organizer` or `admin` role.

| Area | Routes |
|---|---|
| Auth | `POST /register`, `POST /login`, `POST /change-password`, `POST /forgot-password`, `POST /reset-password`, `POST /verify-code` |
| Bootstrap | `GET /bootstrap` — everything the app needs in one call, used on page load |
| Users | `GET /users`, `PATCH /users/:email/profile`, `PATCH /users/:email/status`, `POST /users/:email/decision`, `DELETE /users/:email`, `GET /users/:email/cv` |
| Hackathons | `GET /hackathons`, `POST /hackathons` 🔒👑, `PUT /hackathons/:id` 🔒👑, `DELETE /hackathons/:id` 🔒👑 |
| Announcements | `GET /announcements`, `POST /announcements` 🔒👑, `DELETE /announcements/:id` 🔒👑 |
| Scoring rubric | `GET /scoring-config`, `PUT /scoring-config` 🔒👑 |
| Registrations | `GET /registrations`, `POST /registrations`, `DELETE /registrations` |
| Submissions | `GET /submissions`, `POST /submissions`, `PUT /submissions/:id`, `DELETE /submissions/:id` |
| Evaluations | `GET /evaluations`, `POST /evaluations` |
| Judge/mentor assignment | `GET/POST/DELETE /assignments`, `GET/POST /mentor-assignments` |
| Mentor Q&A | `GET/POST /questions`, `PATCH /questions/:id` |
| Discussion board | `GET /discussion`, `POST /discussion` 🔒, `DELETE /discussion/:id` 🔒 (own post or 👑) |
| Event feedback | `GET /feedback`, `POST /feedback` 🔒 (participant role), `DELETE /feedback/:id` 🔒 (own or 👑) |
| AI | `POST /ask-ai` (Mentor Q&A), `POST /faq-chat` (HackHub Assistant) |

---

## Known limitations

- **File uploads** are stored as base64 inside MongoDB documents (same approach used for CV uploads
  at registration). This works well for typical submission files but isn't meant for very large
  files — there's an 8MB client-side cap. For production use at scale, swap this for object storage
  (S3, etc.).
- **Social sharing** (X / Facebook / Instagram) opens each platform's own share dialog for the
  organizer to confirm and post — there's no fully automated posting, since that requires each
  platform's own developer app approval and per-account OAuth, which is outside the scope of this
  project.
- The scoring rubric is a single shared set of criteria for the whole platform, not customizable
  per hackathon.

---

## Validation, teams, judging rules & calendar (Nov 2026 update)

**Hackathon dates & times** – creating/editing a hackathon is validated on the server (and instantly in the form): real dates, start not in the past, end ≥ start, duration fits the date range, submission deadline inside the event, timeline milestones complete / inside the event / no duplicates or same-time clashes, parsable team size, and **no clash with another hackathon**: overlapping dates are refused when the two share the location or a category; hackathons with a different location *and* different categories can run in parallel (back-to-back is always fine). Participants also can't join two hackathons that overlap.

**Teams** – participants create a team, invite people **by email** (accepting registers the invitee for the hackathon) or let others join an open team. Team size is limited by the hackathon's *Team Size* (e.g. "2–5 members", enforced atomically on the server). Submitting requires a team whose size is within the limits (solo is allowed when the minimum is 1). Teams lock once judging starts.

**Judging** – one evaluation per judge per submission (final). Once a judge has evaluated, an admin/organizer can't remove that judge from the hackathon, delete the judge account, or delete the evaluated submission. The leaderboard shows every judge's scores per criterion with the **average** as the last row.

**Submission files** – allowed types: `.pdf .doc .docx .ppt .pptx .zip .png .jpg .jpeg .txt .md`, max 8 MB. The server checks extension, size **and file contents** (so a renamed `.exe` is rejected).

**Calendar** – `/calendar`: month view of all hackathons with deadlines and milestones, category filter, day details.

`server/validation.js` and `client/src/lib/validation.js` are the same file (shared rules) — edit both together.

### Tests
```bash
cd client && npm test
cd server && npm test                                   # rule unit tests
cd server && TEST_MONGO_URI=mongodb://127.0.0.1:27017/hackhub_test npm test   # + API integration tests (wipes that DB)
```

---

## Group member features (Dec 2026 update)

Every requirement from the three member task lists, and where it lives. (Member 2's items 5–8 are the
same as Member 3's items 1, 2, 4 and 5, so they're implemented once.)

### Member 1 — Hackathon & Admin Management
| # | Requirement | Where |
|---|---|---|
| 1 | Search teams by name | **Search Teams** page (`/team-search`, `TeamSearch.jsx`) — filter by hackathon and status; shows members, size rule, project status |
| 2 | Hackathon policies | `HACKATHON_POLICIES` + `validateHackathon()` in `validation.js` (shared by API and client); listed on Create Hackathon |
| 3 | Multiple categories | `Hackathon.categories` (main category first, max 3). Create/Edit forms, filters, reports, calendar, archive, category rename/delete all use it |
| 4 | Upcoming / Ongoing / Ended | `hackathonStatus()` + `StatusBadge.jsx` on the admin dashboard, Manage Hackathons, reports, details, dashboards |
| 5 | Hackathon summary on admin dashboard | `hackathonSummary()` in `store.js`, "Hackathon summary" panel in `AdminDashboard.jsx` |
| 6 | Reports for a time period | Reports page **Period** filter (presets or custom from/to); the printout shows the period |

### Member 2 — Judges & Mentors
| # | Requirement | Where |
|---|---|---|
| 1 | Assign judges by specialization | Judges belong to categories and only receive requests for hackathons in them (see “Judge & mentor categories” below); optional expertise ranks them (★). **⚡ Send requests automatically** (`POST /api/hackathons/:id/auto-assign-judges`) |
| 2 | Monitor judge assignments | **Judge Assignments** page (`/judge-assignments`) — judges per hackathon, specialization fit, evaluation progress, idle judges |
| 3 | Mentor messages, files & videos; participants download | **Mentor messages & files** page (`/mentor-resources/:id`). `MentorMessage` + `MentorFile` models; up to 5 files × 10 MB (documents, images, ZIP, MP4/MOV/WebM), contents checked by file signature |
| 4 | Search mentors and view history | **Mentor History** page (`/mentor-history`, admins) — search by name/email/organization/specialization; hackathons, answers, messages, files & downloads, recent activity |
| 5 | Search judges and view history | **Judge History** page (`/judge-history`, admins) — search by name/email/organization/category/specialization; hackathons judged, request status (accepted/pending/declined + reason), projects evaluated, average score given, certificates, recent activity. API: `GET /api/judges`, `GET /api/judges/:email/history` |
| 6 | Monitor and assign mentors | **Mentor Assignments** page (`/mentor-assignments`, admins & organizers) — each hackathon's mentor, category fit, unanswered participant questions, assign / change / remove the mentor (only active mentors in the hackathon's categories are offered), idle mentors |

### Member 3 — Notifications, Emails & Certificates
| # | Requirement | Where |
|---|---|---|
| 1 | Email notifications | `notify()` in `server/index.js` = bell notification + email. Sent for: joining a hackathon, project submitted, judge/mentor assigned, announcements, schedule changes, mentor posts, new applications (to admins), account blocked/re-activated, closing date reached, certificates |
| 2 | Certificates for every role | `certificatePdf.js` (no library needed): participants (1st–3rd place get achievement certificates), judges who scored ≥1 project, the mentor, the organizer, the closing admin. Each has a verification ID (`/verify-certificate/:code`) |
| 3 | Closing date required | `closingDate` on create (on/after the end date, ≤ 30 days later); editable until closed |
| 4 | Notify admin at closing date | Hourly job `notifyClosingDates()` → bell + email to every active admin; dashboard shows "reached the closing date" with a Close button |
| 5 | Automatic certificates on close | `POST /api/hackathons/:id/close` locks the hackathon, creates the certificates and emails each PDF. Everyone can download theirs from **My Certificates** (`/certificates`); admins can see all and re-send |

New API routes: `/api/hackathons/:id/close-preview`, `/api/hackathons/:id/close`, `/api/certificates…`,
`/api/mentor-messages…`, `/api/mentor-files/:id`, `/api/mentors…`, `/api/notifications…`,
`/api/hackathons/:id/auto-assign-judges`.

Also tightened: changing a user's status, approving/rejecting, deleting a user and editing a profile now
require a logged-in admin (or, for profiles, the account owner). The email transporter is created once
and reused.

---

## Judge & mentor categories and judging requests (Dec 2026)

- **Categories for judges and mentors.** Like organizers, judges and mentors belong to one or more
  categories (chosen at sign-up, required; admins can change them in Manage Users or on the
  Judges & Mentors page). They can only be assigned to hackathons that include one of their
  categories — enforced by the API (`POST /api/assignments`, `POST /api/mentor-assignments`) and the
  pickers in Manage Hackathons only list eligible people. "Specializations" is now optional
  "expertise" detail.
- **Judges & Mentors by Category** (`/judges-mentors`, `CategoryStaff.jsx`): pick a category from the
  dropdown to see its judges and mentors, what they're currently on, pending/declined requests, and
  any accounts with no category. Admins can edit categories there.
- **Judging requests.** Assigning a judge now sends a request (bell + email). The judge answers on the
  Judge Dashboard (`JudgeRequests.jsx`, `POST /api/assignments/:id/respond`): **Accept**, or **Decline**
  with a required reason (10–500 characters). The organizer who asked is notified either way, with
  the reason. Only accepted judges can score projects, appear as judges, or get judge certificates.
  Declined requests stay visible (with the reason) in Manage Hackathons and Judge Assignments and can
  be sent again; pending ones can be cancelled. Decline reasons are only shown to organizers, admins
  and the judge. "Send requests automatically" picks active judges from the hackathon's categories.
- Existing judges/mentors without a category need one before they can be assigned; existing
  assignments from before requests existed count as accepted.

---

## Review comments → where each is handled

| Review comment | How the project handles it | Where |
|---|---|---|
| **Duplicate events with the same date and resource; clash management** | Two active hackathons clash when their dates overlap and they share the location or a category; with a different location and different categories they can run in parallel (ended/deleted ones don't count). The same title + start date is rejected as a duplicate. Applies on create, on editing dates, and when restoring an archived hackathon. | `server/validation.js` → `validateHackathon`, `PUT/POST /api/hackathons` |
| **All validations** | Name, location, description required (with length limits); real dates, start not in the past, end ≥ start; duration readable and fits the dates; submission deadline inside the event; milestones named, dated, inside the event, no duplicates/same-time; team size readable. Participants can't join overlapping hackathons or more than 2. Teams, invites, submissions, evaluations (score ranges), files and signup email are validated server-side; forms show the same messages instantly. | `validation.js` (shared), `server/index.js` |
| **Event and teams management** | Organizers/admins create, edit, archive/restore hackathons and see every team (members, size validity, project status) under each hackathon in *Manage Hackathons*. | `ManageHackathons.jsx`, `TeamsOverview.jsx` |
| **Calendar** | Month calendar of all hackathons with deadlines and milestones. | `/calendar` |
| **Team management** | Create/join (open or invite-only), invite **by email** (accepting also registers), leader removes members / transfers leadership on leave / disbands, size limits from the hackathon, atomic seat check, team must be valid to submit, team locks once judging starts. | `TeamPanel.jsx`, `/api/teams*`, `/api/team-invites*` |
| **Multiple judges per submission** | Any number of assigned judges can each evaluate a submission once (unique per judge+submission); evaluations are final. | `POST /api/evaluations` |
| **A judge is deleted – what happens to their evaluated projects?** | A judge who has evaluated **can't be deleted or removed from the hackathon** (block the account instead), and an evaluated project can't be deleted, so scores are never orphaned. Each evaluation also stores the judge's name. A judge who never scored can be deleted; their assignments are cleaned up automatically. | `DELETE /api/users`, `/api/assignments`, `/api/submissions` |
| **Leaderboard shows combined judge score** | Each project shows the average of all judges (used for ranking); opening a row shows every judge's scores per criterion, feedback, the combined total and the average. | `Leaderboard.jsx`, `judgeBreakdownFor` |
| **Submission file types clearly defined** | `.pdf .doc .docx .ppt .pptx .txt .md .zip .png .jpg .jpeg`, max 8 MB, listed on the hackathon page and the submit page; the server checks extension, size **and file contents**. | `AcceptedFiles.jsx`, `validateFileUpload` |
