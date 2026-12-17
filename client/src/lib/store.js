// Centralized data store backed by the HackHub API + MongoDB.
//
// Components use the same SYNCHRONOUS function signatures as before. We keep
// an in-memory cache that is hydrated from the API on app boot and updated
// optimistically on writes (which also fire-and-forget to the server).

import { api } from "./api";
import { currentUser } from "./auth";
import {
  notifyHackathonCreated,
  notifyNewSubmission,
  notifyUserRegistered,
} from "./notifications";

import {
  deadlinePassed,
  rangesOverlap,
  suggestFreeSlot,
  teamLimitsFor,
  teamSizeProblem,
  validateHackathon,
  hackathonStatus,
  readyToClose,
  effectiveClosingDate,
  hackathonCategories,
  specializationMatches,
  MENTOR_MAX_FILES,
  validateMentorFileMeta,
} from "./validation";

export const MAX_HACKATHONS_PER_PARTICIPANT = 2;

// ---------- Categories, permissions & archive ----------
const todayStr = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD

// A hackathon is archived once manually archived OR its end date has passed.
export function isArchived(h) {
  if (!h) return false;
  return !!h.archived || (!!h.endDate && h.endDate < todayStr());
}
export function isAdmin() { return currentUser()?.role === "admin"; }

// Categories the logged-in organizer is assigned to. Reads the live user record
// (so admin changes apply on refresh), falling back to the saved session.
export function myCategories() {
  const me = currentUser();
  if (!me) return [];
  if (me.role === "admin") return getCategories();
  const live = cache.users.find((u) => (u.email || "").toLowerCase() === me.email.toLowerCase());
  return (live?.categories || me.categories || []).slice();
}
// Admin: everything. Organizer: only hackathons in an assigned category.
export function canManage(h) {
  const me = currentUser();
  if (!me || !h) return false;
  if (me.role === "admin") return true;
  if (me.role === "organizer") return myCategories().includes(h.category);
  return false;
}
// Hackathons the current user may manage (admin = all, organizer = assigned categories).
export function manageableHackathons() {
  return cache.hackathons.filter(canManage);
}

// ---------- Categories (managed by admins, stored in MongoDB) ----------
export function getCategories() { return cache.categories.map((c) => c.name); }
export function getCategoryRecords() { return cache.categories.slice(); }
export async function refreshCategories() {
  try { cache.categories = await api.get("/api/categories"); } catch {}
}
const sortCategories = () => { cache.categories.sort((a, b) => a.name.localeCompare(b.name)); };
export async function addCategory(name) {
  const row = await api.post("/api/categories", { name });
  cache.categories = [...cache.categories.filter((c) => c.id !== row.id), row];
  sortCategories();
  return row;
}
// Renaming cascades to hackathons, announcements and organizers on the server,
// so pull those back down afterwards.
export async function renameCategory(id, name) {
  const row = await api.put(`/api/categories/${id}`, { name });
  cache.categories = cache.categories.map((c) => (c.id === id ? row : c));
  sortCategories();
  await Promise.all([refreshHackathons(), refreshUsers(), refreshAnnouncements()]);
  return row;
}
export async function removeCategory(id) {
  await api.del(`/api/categories/${id}`);
  const gone = cache.categories.find((c) => c.id === id);
  cache.categories = cache.categories.filter((c) => c.id !== id);
  if (gone) {
    cache.users = cache.users.map((u) =>
      (u.categories || []).includes(gone.name) ? { ...u, categories: u.categories.filter((x) => x !== gone.name) } : u
    );
  }
}

// Module-level cache shared by all consumers
export const cache = {
  categories: [],
  users: [],
  hackathons: [],
  registrations: [],
  submissions: [],
  evaluations: [],
  assignments: [],
  mentorAssignments: [],
  questions: [],
  announcements: [],
  scoringCriteria: [],
  discussionPosts: [],
  eventFeedback: [],
  teams: [],
  teamInvites: [],
  ready: false,
};

// ---------- Bootstrap ----------
export async function bootstrap() {
  try {
    const data = await api.get("/api/bootstrap");
    cache.categories = data.categories || [];
    cache.users = data.users || [];
    cache.hackathons = data.hackathons || [];
    cache.registrations = data.registrations || [];
    cache.submissions = data.submissions || [];
    cache.evaluations = data.evaluations || [];
    cache.assignments = data.assignments || [];
    cache.mentorAssignments = data.mentorAssignments || [];
    cache.questions = data.questions || [];
    cache.announcements = data.announcements || [];
    cache.scoringCriteria = data.scoringConfig?.criteria || [];
    cache.teams = data.teams || [];
  } catch (e) {
    console.error("Bootstrap failed:", e.message);
  } finally {
    cache.ready = true;
  }
}

export async function refreshUsers() {
  try { cache.users = await api.get("/api/users"); } catch {}
}
export async function refreshHackathons() {
  try { cache.hackathons = await api.get("/api/hackathons"); } catch {}
}
export async function refreshAnnouncements() {
  try { cache.announcements = await api.get("/api/announcements"); } catch {}
}
export async function refreshScoringCriteria() {
  try {
    const doc = await api.get("/api/scoring-config");
    cache.scoringCriteria = doc.criteria || [];
  } catch {}
}
export async function refreshDiscussion(hackathonId) {
  try {
    const q = hackathonId ? `?hackathonId=${encodeURIComponent(hackathonId)}` : "";
    cache.discussionPosts = await api.get(`/api/discussion${q}`);
  } catch {}
}
export async function refreshFeedback(hackathonId) {
  try {
    const q = hackathonId ? `?hackathonId=${encodeURIComponent(hackathonId)}` : "";
    cache.eventFeedback = await api.get(`/api/feedback${q}`);
  } catch {}
}
export async function refreshRegistrations() {
  try { cache.registrations = await api.get("/api/registrations"); } catch {}
}
export async function refreshSubmissions() {
  try { cache.submissions = await api.get("/api/submissions"); } catch {}
}
export async function refreshEvaluations() {
  try { cache.evaluations = await api.get("/api/evaluations"); } catch {}
}
export async function refreshAssignments() {
  try { cache.assignments = await api.get("/api/assignments"); } catch {}
}
export async function refreshMentorAssignments() {
  try { cache.mentorAssignments = await api.get("/api/mentor-assignments"); } catch {}
}
export async function refreshQuestions() {
  try { cache.questions = await api.get("/api/questions"); } catch {}
}

// kept for compatibility; seeding now lives on the server.
export function ensureSeed() {}

// ---------- Hackathons ----------
export function getHackathons() { return cache.hackathons.slice(); }
export function getHackathon(id) { return cache.hackathons.find((h) => h.id === id); }
// Problems with a hackathon's dates / times / team size / venue clashes (empty = fine).
// The server enforces the same rules; this just gives instant feedback.
export function hackathonProblems(input, existingId = null) {
  const existing = existingId ? getHackathon(existingId) : null;
  const others = cache.hackathons.filter((h) => h.id !== existingId && !isArchived(h));
  return validateHackathon(input, { existing, others });
}
// Earliest free dates (same length) at this location — i.e. not overlapping any active hackathon
// that uses the same location — or null.
// Earliest free dates for an event at `location` in `categories`: only hackathons at the same
// location or sharing a category block days (the others may run in parallel).
const normLoc = (s) => (s || "").trim().toLowerCase().replace(/\s+/g, " ");
export function freeSlotFor(startDate, endDate, location, existingId = null, categories = []) {
  const mine = (categories || []).map((c) => c.toLowerCase());
  const others = cache.hackathons.filter((h) => h.id !== existingId && !isArchived(h) &&
    (normLoc(h.location) === normLoc(location) || hackathonCategories(h).some((c) => mine.includes(c.toLowerCase()))));
  return suggestFreeSlot(startDate, endDate, others);
}
// Resolves with the saved hackathon, or rejects with the server's explanation.
export async function createHackathon(input) {
  const me = currentUser();
  const payload = { ...input, organizerEmail: me?.email || "system" };
  const row = await api.post("/api/hackathons", payload);
  cache.hackathons.push(row);
  notifyHackathonCreated(cache.users, row);
  return row;
}
export function updateHackathon(id, patch) {
  const prev = cache.hackathons.find((h) => h.id === id);
  cache.hackathons = cache.hackathons.map((h) => h.id === id ? { ...h, ...patch } : h);
  return api.put(`/api/hackathons/${id}`, patch).then((row) => {
    cache.hackathons = cache.hackathons.map((h) => (h.id === id ? row : h));
    return row;
  }).catch((e) => {
    if (prev) cache.hackathons = cache.hackathons.map((h) => (h.id === id ? prev : h));
    refreshHackathons();
    throw e;
  });
}

export function setArchived(id, archived) {
  const prev = cache.hackathons.find((h) => h.id === id);
  cache.hackathons = cache.hackathons.map((h) => h.id === id ? { ...h, archived } : h);
  return api.put(`/api/hackathons/${id}`, { archived }).then((row) => {
    cache.hackathons = cache.hackathons.map((h) => h.id === id ? row : h);
    return row;
  }).catch((e) => {
    if (prev) cache.hackathons = cache.hackathons.map((h) => h.id === id ? prev : h);
    throw e;
  });
}

// ---------- Announcements & ads ----------
// An announcement may carry a link (another HackHub hackathon or an external URL),
// which makes it work as an advertisement.
export function announcementsFor(hackathonId) {
  return cache.announcements
    .filter((a) => a.hackathonId === hackathonId)
    .slice()
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}
export function adHasLink(a) { return !!(a?.linkedHackathonId || a?.linkUrl); }
// An ad pointing at a hackathon that has since been archived/removed is stale:
// there is nothing left to join, so readers shouldn't see it.
export function isAdLive(a) {
  if (!a?.linkedHackathonId) return true;
  const target = getHackathon(a.linkedHackathonId);
  return !!target && !isArchived(target);
}
const linkFields = (link = {}) => ({
  linkedHackathonId: link.linkedHackathonId || "",
  linkUrl: (link.linkUrl || "").trim(),
  linkLabel: (link.linkLabel || "").trim(),
});
export function publishAnnouncement(hackathonId, title, message, link) {
  const me = currentUser();
  const payload = { hackathonId, title, message, ...linkFields(link), organizerEmail: me?.email || "system" };
  const tempId = "tmp-" + Math.random().toString(36).slice(2);
  const tempRow = { ...payload, id: tempId, createdAt: Date.now() };
  cache.announcements = [tempRow, ...cache.announcements];
  return api.post("/api/announcements", payload).then((row) => {
    const i = cache.announcements.findIndex((a) => a.id === tempId);
    if (i >= 0) cache.announcements[i] = row;
    return row;
  }).catch((e) => {
    cache.announcements = cache.announcements.filter((a) => a.id !== tempId);
    refreshAnnouncements();
    throw e;
  });
}
// Announce / advertise on every active hackathon in a category at once.
export function publishCategoryAnnouncement(category, title, message, link) {
  return api.post("/api/announcements", { category, title, message, ...linkFields(link) }).then((res) => {
    const rows = res.created || [];
    cache.announcements = [...rows, ...cache.announcements];
    return rows;
  });
}
export function deleteAnnouncement(id) {
  cache.announcements = cache.announcements.filter((a) => a.id !== id);
  api.del(`/api/announcements/${id}`).catch((e) => { console.error(e); refreshAnnouncements(); });
}
// Active hackathons an ad can point to (any hackathon on the platform, not just your own).
export function promotableHackathons(excludeId) {
  return cache.hackathons
    .filter((h) => !isArchived(h) && h.id !== excludeId && !String(h.id).startsWith("tmp-"))
    .slice()
    .sort((a, b) => (a.title || "").localeCompare(b.title || ""));
}

// ---------- Scoring Criteria (shared rubric, stored in MongoDB) ----------
// All judges read this same list, so scores are directly comparable and the
// leaderboard's totals mean the same thing for every submission.
export function getScoringCriteria() {
  return cache.scoringCriteria.slice();
}
export async function saveScoringCriteria(criteria) {
  const doc = await api.put("/api/scoring-config", { criteria });
  cache.scoringCriteria = doc.criteria || [];
  return cache.scoringCriteria;
}

// ---------- Discussion Board ----------
// Open threads per hackathon: any post can be replied to by anyone
// (participants, mentors, organizers), unlike the mentor-directed Q&A.
export function discussionThreadsFor(hackathonId) {
  const posts = cache.discussionPosts.filter((p) => p.hackathonId === hackathonId);
  const roots = posts.filter((p) => !p.parentId).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return roots.map((root) => ({
    ...root,
    replies: posts
      .filter((p) => p.parentId === root.id)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
  }));
}
export function postDiscussion(hackathonId, message, parentId = null) {
  const me = currentUser();
  if (!me) throw new Error("Login required.");
  if (!message.trim()) throw new Error("Message cannot be empty.");
  const payload = { hackathonId, parentId, message: message.trim(), authorName: me.fullName || me.name || me.email };
  const temp = {
    ...payload,
    id: "tmp-" + Math.random(),
    authorEmail: me.email,
    authorRole: me.role,
    createdAt: Date.now(),
  };
  cache.discussionPosts = [...cache.discussionPosts, temp];
  return api.post("/api/discussion", payload).then((row) => {
    const i = cache.discussionPosts.findIndex((p) => p.id === temp.id);
    if (i >= 0) cache.discussionPosts[i] = row;
    return row;
  }).catch((e) => {
    cache.discussionPosts = cache.discussionPosts.filter((p) => p.id !== temp.id);
    throw e;
  });
}
export function deleteDiscussionPost(id) {
  cache.discussionPosts = cache.discussionPosts.filter((p) => p.id !== id && p.parentId !== id);
  api.del(`/api/discussion/${id}`).catch((e) => { console.error(e); refreshDiscussion(); });
}

// ---------- Event Feedback ----------
export function feedbackFor(hackathonId) {
  return cache.eventFeedback
    .filter((f) => f.hackathonId === hackathonId)
    .slice()
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}
export function myFeedbackFor(hackathonId) {
  const me = currentUser();
  if (!me) return null;
  return cache.eventFeedback.find(
    (f) => f.hackathonId === hackathonId && (f.participantEmail || "").toLowerCase() === me.email.toLowerCase()
  ) || null;
}
export function feedbackSummary(hackathonId) {
  const list = feedbackFor(hackathonId);
  if (!list.length) return { count: 0, average: null, positive: 0, neutral: 0, negative: 0 };
  const average = list.reduce((s, f) => s + (Number(f.rating) || 0), 0) / list.length;
  return {
    count: list.length,
    average,
    positive: list.filter((f) => f.sentiment === "positive").length,
    neutral: list.filter((f) => f.sentiment === "neutral").length,
    negative: list.filter((f) => f.sentiment === "negative").length,
  };
}
export function submitFeedback(hackathonId, rating, comment) {
  const me = currentUser();
  if (!me) throw new Error("Login required.");
  const payload = { hackathonId, rating, comment, participantName: me.fullName || me.name || me.email };
  return api.post("/api/feedback", payload).then((row) => {
    const i = cache.eventFeedback.findIndex(
      (f) => f.hackathonId === hackathonId && (f.participantEmail || "").toLowerCase() === me.email.toLowerCase()
    );
    if (i >= 0) cache.eventFeedback[i] = row; else cache.eventFeedback = [row, ...cache.eventFeedback];
    return row;
  });
}
export function deleteFeedback(id) {
  cache.eventFeedback = cache.eventFeedback.filter((f) => f.id !== id);
  api.del(`/api/feedback/${id}`).catch((e) => { console.error(e); refreshFeedback(); });
}

// ---------- Team Matching (recommendation system) ----------
// Ranks other joined participants in a hackathon by how good a teammate
// match they'd be for the current user: participants who share interests
// (aligned on what they want to build) and bring complementary skills
// (skills the current user doesn't already have) score highest.
const norm2 = (s) => (s || "").toString().trim().toLowerCase();

export function teamMatchesFor(hackathonId) {
  const me = currentUser();
  if (!me) return [];
  const meUser = cache.users.find((u) => u.email.toLowerCase() === me.email.toLowerCase());
  const mySkills = (meUser?.skills || []).map(norm2).filter(Boolean);
  const myInterests = (meUser?.interests || []).map(norm2).filter(Boolean);

  const joinedEmails = [...new Set(
    cache.registrations
      .filter((r) => r.hackathonId === hackathonId)
      .map((r) => norm2(r.participantEmail))
      .filter((e) => e && e !== me.email.toLowerCase())
  )];

  const candidates = joinedEmails.map((email) => {
    const u = cache.users.find((x) => x.email.toLowerCase() === email);
    if (!u) return null;
    const theirSkills = (u.skills || []).map(norm2).filter(Boolean);
    const theirInterests = (u.interests || []).map(norm2).filter(Boolean);

    const sharedInterests = myInterests.filter((i) => theirInterests.includes(i));
    const interestUnion = new Set([...myInterests, ...theirInterests]);
    const interestScore = interestUnion.size ? sharedInterests.length / interestUnion.size : 0;

    const complementarySkills = theirSkills.filter((s) => !mySkills.includes(s));
    const skillScore = theirSkills.length ? complementarySkills.length / theirSkills.length : 0;

    const score = Math.round((interestScore * 0.5 + skillScore * 0.5) * 100);

    return { user: u, score, sharedInterests, complementarySkills };
  }).filter(Boolean);

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}
// "Deleting" archives the hackathon (reason "deleted"); nothing is destroyed, so
// registrations, submissions and scores stay in the cache and in the database.
export function deleteHackathon(id) {
  const prev = cache.hackathons.find((h) => h.id === id);
  cache.hackathons = cache.hackathons.map((h) =>
    h.id === id ? { ...h, archived: true, archivedReason: "deleted", archivedAt: new Date().toISOString() } : h
  );
  return api.del(`/api/hackathons/${id}`).then((res) => {
    if (res?.hackathon) cache.hackathons = cache.hackathons.map((h) => (h.id === id ? res.hackathon : h));
    return res;
  }).catch((e) => {
    if (prev) cache.hackathons = cache.hackathons.map((h) => (h.id === id ? prev : h));
    throw e;
  });
}

// ---------- Registrations ----------
export function getRegistrations() { return cache.registrations.slice(); }
export function isJoined(hackathonId, email) {
  const me = email || currentUser()?.email;
  if (!me) return false;
  const m = me.toLowerCase();
  return cache.registrations.some((r) => r.hackathonId === hackathonId && (r.participantEmail || "").toLowerCase() === m);
}
export function joinedCount(email) {
  const me = email || currentUser()?.email;
  if (!me) return 0;
  const m = me.toLowerCase();
  // Archived (ended / deleted) hackathons no longer count towards the limit.
  return cache.registrations.filter((r) => {
    if ((r.participantEmail || "").toLowerCase() !== m) return false;
    const h = cache.hackathons.find((x) => x.id === r.hackathonId);
    return !!h && !isArchived(h);
  }).length;
}
// Why the current user can't join this hackathon at all (or null) — the server re-checks all of this.
export function joinProblem(hackathonId) {
  const me = currentUser();
  const h = getHackathon(hackathonId);
  if (!me || !h) return null;
  if (isJoined(hackathonId, me.email)) return null;
  if (joinedCount(me.email) >= MAX_HACKATHONS_PER_PARTICIPANT) {
    return `You can join a maximum of ${MAX_HACKATHONS_PER_PARTICIPANT} hackathons.`;
  }
  return null;
}
// Overlapping another hackathon you've joined isn't forbidden — the participant is warned and decides.
export const OVERLAP_WARNING = "You are already registered for another hackathon during this period. Are you sure you want to join?";
export function joinWarning(hackathonId) {
  const me = currentUser();
  const h = getHackathon(hackathonId);
  if (!me || !h || isJoined(hackathonId, me.email)) return null;
  const clash = myJoinedHackathons().find((o) => !isArchived(o) && rangesOverlap(h.startDate, h.endDate, o.startDate, o.endDate));
  if (!clash) return null;
  return `${OVERLAP_WARNING}\n\n(Overlaps with "${clash.title}", ${clash.startDate} → ${clash.endDate}.)`;
}
// `confirmOverlap` means the participant has seen the overlap warning and chose to join anyway.
export function joinHackathon(hackathonId, { confirmOverlap = false } = {}) {
  const me = currentUser();
  if (!me) throw new Error("Login required.");
  if (isJoined(hackathonId, me.email)) return Promise.resolve();
  const problem = joinProblem(hackathonId);
  if (problem) throw new Error(problem);
  if (!confirmOverlap) {
    const warning = joinWarning(hackathonId);
    if (warning) { const e = new Error(warning); e.code = "overlap"; throw e; }
  }
  cache.registrations.push({ id: "tmp-" + Math.random(), hackathonId, participantEmail: me.email.toLowerCase() });
  return api.post("/api/registrations", { hackathonId, participantEmail: me.email, ...(confirmOverlap ? { confirmOverlap: true } : {}) })
    .then(() => refreshRegistrations())
    .catch(async (e) => { await refreshRegistrations(); throw e; });
}
// Leaving also removes you from your team; the server refuses if that would break a submitted team.
export function leaveHackathon(hackathonId) {
  const me = currentUser();
  if (!me) return Promise.resolve();
  const m = me.email.toLowerCase();
  const before = cache.registrations;
  cache.registrations = cache.registrations.filter(
    (r) => !(r.hackathonId === hackathonId && (r.participantEmail || "").toLowerCase() === m)
  );
  return api.del("/api/registrations", { hackathonId, participantEmail: me.email })
    .then(() => refreshTeams())
    .catch((e) => { cache.registrations = before; refreshRegistrations(); throw e; });
}
export function myJoinedHackathons() {
  const me = currentUser();
  if (!me) return [];
  const m = me.email.toLowerCase();
  const ids = new Set(
    cache.registrations.filter((r) => (r.participantEmail || "").toLowerCase() === m).map((r) => r.hackathonId)
  );
  return cache.hackathons.filter((h) => ids.has(h.id));
}

// ---------- Submissions ----------
export function getSubmissions() { return cache.submissions.slice(); }
// Resolve with the saved submission or reject with the server's explanation.
export async function submitProject(input) {
  const me = currentUser();
  if (!me) throw new Error("Login required.");
  const payload = { ...input, participantEmail: me.email, status: "Submitted" };
  const row = await api.post("/api/submissions", payload);
  cache.submissions = [...cache.submissions.filter((s) => s.id !== row.id), row];
  const hackathon = cache.hackathons.find((h) => h.id === row.hackathonId);
  notifyNewSubmission(cache.users, row, hackathon);
  return row;
}
export async function updateSubmission(id, input) {
  const me = currentUser();
  if (!me) throw new Error("Login required.");
  const row = await api.put(`/api/submissions/${id}`, { ...input, participantEmail: me.email });
  cache.submissions = cache.submissions.map((s) => (s.id === id ? row : s));
  return row;
}
// The entry that belongs to me — my team's, or my own when I'm not on a team.
export function submissionForMe(hackathonId) {
  const me = currentUser();
  if (!me) return undefined;
  const m = me.email.toLowerCase();
  const team = myTeamFor(hackathonId);
  return cache.submissions.find((s) =>
    s.hackathonId === hackathonId &&
    ((team && s.teamId === team.id) || (s.participantEmail || "").toLowerCase() === m)
  );
}
export function mySubmissions() {
  const me = currentUser();
  if (!me) return [];
  const m = me.email.toLowerCase();
  return cache.submissions.filter((s) => (s.participantEmail || "").toLowerCase() === m);
}
export function submissionsForHackathon(hackathonId) {
  return cache.submissions.filter((s) => s.hackathonId === hackathonId);
}
export function submissionsForOrganizer() {
  const ids = new Set(manageableHackathons().map((h) => h.id));
  return cache.submissions.filter((s) => ids.has(s.hackathonId));
}
// Projects that judges have scored can never be removed (the server enforces it too).
export function deleteSubmission(id) {
  const n = evaluationCountForSubmission(id);
  if (n > 0) return Promise.reject(new Error(`This project has already been evaluated by ${n} judge${n === 1 ? "" : "s"} and can't be removed.`));
  const before = cache.submissions;
  cache.submissions = cache.submissions.filter((s) => s.id !== id);
  return api.del(`/api/submissions/${id}`).catch((e) => { cache.submissions = before; refreshSubmissions(); throw e; });
}

// ---------- Judge Assignments ----------
// Organizers send judges a request; it only counts once the judge accepts. Rows from before
// requests existed have no status and count as accepted.
export const isAcceptedJudge = (a) => !!a && a.status !== "pending" && a.status !== "declined";
export function getAssignments() { return cache.assignments.filter(isAcceptedJudge); }
export function judgesForHackathon(hackathonId) {
  return cache.assignments
    .filter((a) => a.hackathonId === hackathonId && a.judgeEmail && isAcceptedJudge(a))
    .map((a) => a.judgeEmail);
}
// Every request for a hackathon (accepted, pending, declined), for organizers to follow up.
export function judgeRequestsForHackathon(hackathonId) {
  return cache.assignments.filter((a) => a.hackathonId === hackathonId && a.judgeEmail);
}
// The logged-in judge's requests that still need an answer, newest first.
export function myPendingJudgeRequests() {
  const me = currentUser();
  if (!me) return [];
  const m = me.email.trim().toLowerCase();
  return cache.assignments
    .filter((a) => (a.judgeEmail || "").toLowerCase() === m && a.status === "pending")
    .map((a) => ({ request: a, hackathon: getHackathon(a.hackathonId) }))
    .filter((r) => r.hackathon)
    .sort((x, y) => String(y.request.requestedAt || "").localeCompare(String(x.request.requestedAt || "")));
}
export async function respondToJudgeRequest(id, decision, reason = "") {
  const row = await api.post(`/api/assignments/${id}/respond`, { decision, reason });
  cache.assignments = cache.assignments.map((a) => (a.id === id ? row : a));
  return row;
}

// ---------- Categories of judges & mentors ----------
// Judges and mentors belong to categories and can only be put on hackathons in one of them.
const lower = (x) => String(x || "").toLowerCase();
export function sharedCategoriesWith(user, hackathon) {
  const mine = (user?.categories || []).map(lower);
  return hackathonCategories(hackathon).filter((c) => mine.includes(lower(c)));
}
export function staffInCategory(category, role) {
  return cache.users
    .filter((u) => u.role === role && (!category || (u.categories || []).some((c) => lower(c) === lower(category))))
    .sort((a, b) => (a.fullName || a.name || "").localeCompare(b.fullName || b.name || ""));
}
export const staffWithoutCategory = (role) => cache.users.filter((u) => u.role === role && !(u.categories || []).length);
export function eligibleMentorsFor(hackathonId) {
  const h = getHackathon(hackathonId);
  return cache.users
    .filter((u) => u.role === "mentor" && (u.status || "Active") === "Active" && sharedCategoriesWith(u, h).length)
    .sort((a, b) => (a.fullName || "").localeCompare(b.fullName || ""));
}
export const setStaffCategories = (email, categories) => setOrganizerCategories(email, categories);
export function judgeForHackathon(hackathonId) {
  return judgesForHackathon(hackathonId)[0];
}
// Sends a judging request (or re-sends one the judge declined). Resolves once the server answers.
export function addJudge(hackathonId, judgeEmail) {
  const email = (judgeEmail || "").trim().toLowerCase();
  if (!email) return Promise.resolve();
  const existing = cache.assignments.find((a) => a.hackathonId === hackathonId && (a.judgeEmail || "").toLowerCase() === email);
  if (existing && existing.status !== "declined") return Promise.resolve(existing);
  if (!existing) cache.assignments.push({ id: "tmp-" + Math.random(), hackathonId, judgeEmail: email, status: "pending" });
  return api.post("/api/assignments", { hackathonId, judgeEmail: email })
    .then((row) => { refreshAssignments(); return row; })
    .catch((e) => { refreshAssignments(); throw e; });
}
// A judge who has already scored something in this hackathon can't be removed from it.
export function removeJudge(hackathonId, judgeEmail) {
  const email = (judgeEmail || "").trim().toLowerCase();
  const n = judgeEvaluationCount(email, hackathonId);
  if (n > 0) return Promise.reject(new Error(`This judge has already evaluated ${n} project${n === 1 ? "" : "s"} in this hackathon, so they can't be removed.`));
  const before = cache.assignments;
  cache.assignments = cache.assignments.filter(
    (a) => !(a.hackathonId === hackathonId && (a.judgeEmail || "").toLowerCase() === email)
  );
  return api.del("/api/assignments", { hackathonId, judgeEmail: email })
    .then(() => refreshAssignments())
    .catch((e) => { cache.assignments = before; refreshAssignments(); throw e; });
}
export function assignJudge(hackathonId, judgeEmail) {
  const email = (judgeEmail || "").trim().toLowerCase();
  if (!email) {
    cache.assignments = cache.assignments.filter((a) => a.hackathonId !== hackathonId);
    api.post("/api/assignments", { hackathonId, judgeEmail: "" })
      .then(() => refreshAssignments())
      .catch(() => refreshAssignments());
    return;
  }
  addJudge(hackathonId, email);
}
export function submissionsForJudge() {
  const me = currentUser();
  if (!me) return [];
  const m = me.email.trim().toLowerCase();
  const myHackIds = new Set(
    cache.assignments.filter((a) => (a.judgeEmail || "").toLowerCase() === m && isAcceptedJudge(a)).map((a) => a.hackathonId)
  );
  return cache.submissions
    .filter((s) => myHackIds.has(s.hackathonId))
    .map((sub) => ({ sub, hackathon: getHackathon(sub.hackathonId) }));
}

// ---------- Mentor Assignments ----------
export function getMentorAssignments() { return cache.mentorAssignments.slice(); }
export function assignMentor(hackathonId, mentorEmail) {
  const email = (mentorEmail || "").trim().toLowerCase();
  cache.mentorAssignments = cache.mentorAssignments.filter((a) => a.hackathonId !== hackathonId);
  if (email) cache.mentorAssignments.push({ id: "tmp-" + Math.random(), hackathonId, mentorEmail: email });
  return api.post("/api/mentor-assignments", { hackathonId, mentorEmail: email })
    .then((row) => { refreshMentorAssignments(); return row; })
    .catch((e) => { refreshMentorAssignments(); throw e; });
}
export function mentorForHackathon(hackathonId) {
  return cache.mentorAssignments.find((a) => a.hackathonId === hackathonId)?.mentorEmail;
}
export function hackathonsForMentor() {
  const me = currentUser();
  if (!me) return [];
  const m = me.email.trim().toLowerCase();
  const ids = new Set(
    cache.mentorAssignments.filter((a) => (a.mentorEmail || "").toLowerCase() === m).map((a) => a.hackathonId)
  );
  return cache.hackathons.filter((h) => ids.has(h.id));
}

// ---------- Evaluations ----------
export function getEvaluations() { return cache.evaluations.slice(); }
// Resolves once the server has accepted the evaluation (evaluations are final).
export async function evaluateSubmission(input) {
  const me = currentUser();
  if (!me) throw new Error("Login required.");
  const row = await api.post("/api/evaluations", { ...input, judgeEmail: me.email });
  cache.evaluations = [...cache.evaluations.filter((e) => e.id !== row.id), row];
  cache.submissions = cache.submissions.map((s) => s.id === input.submissionId ? { ...s, status: "Evaluated" } : s);
  return row;
}
// The evaluation written by ONE judge (defaults to the logged-in judge).
export function evaluationFor(submissionId, judgeEmail) {
  const who = (judgeEmail || currentUser()?.email || "").toLowerCase();
  return cache.evaluations.find((e) => e.submissionId === submissionId && (e.judgeEmail || "").toLowerCase() === who);
}
export function evaluationsForSubmission(submissionId) {
  return cache.evaluations.filter((e) => e.submissionId === submissionId);
}
export function evaluationCountForSubmission(submissionId) {
  return evaluationsForSubmission(submissionId).length;
}
// How many projects this judge has scored (optionally only within one hackathon).
export function judgeEvaluationCount(email, hackathonId = null) {
  const who = (email || "").toLowerCase();
  const subIds = new Set(
    cache.submissions.filter((s) => !hackathonId || s.hackathonId === hackathonId).map((s) => s.id)
  );
  return cache.evaluations.filter((e) => (e.judgeEmail || "").toLowerCase() === who && subIds.has(e.submissionId)).length;
}

// ---------- Leaderboard ----------
// Ranks a hackathon's submissions by their average judge score.
// A submission's score = mean, across all judges who scored it, of the
// sum of that judge's per-criterion scores (innovation/design/functionality,
// or whatever custom criteria a judge used, via evaluation.scores).
function totalForEvaluation(ev) {
  if (ev.scores && typeof ev.scores === "object" && Object.keys(ev.scores).length) {
    return Object.values(ev.scores).reduce((sum, v) => sum + (Number(v) || 0), 0);
  }
  // legacy fallback for evaluations saved before per-criterion `scores` existed
  return (Number(ev.innovation) || 0) + (Number(ev.design) || 0) + (Number(ev.functionality) || 0);
}

export function leaderboardFor(hackathonId) {
  const submissions = submissionsForHackathon(hackathonId);
  const rows = submissions.map((sub) => {
    const evals = cache.evaluations.filter((e) => e.submissionId === sub.id);
    const totals = evals.map(totalForEvaluation);
    const avgScore = totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : null;
    return {
      submission: sub,
      avgScore,
      judgeCount: evals.length,
    };
  });

  // Judged submissions first (highest average score wins), ties broken by
  // whoever has been reviewed by more judges; unjudged submissions sink to
  // the bottom, ordered by submission date.
  rows.sort((a, b) => {
    if (a.avgScore == null && b.avgScore == null) {
      return (a.submission.createdAt || 0) - (b.submission.createdAt || 0);
    }
    if (a.avgScore == null) return 1;
    if (b.avgScore == null) return -1;
    if (b.avgScore !== a.avgScore) return b.avgScore - a.avgScore;
    return b.judgeCount - a.judgeCount;
  });

  return rows.map((row, i) => ({ ...row, rank: i + 1 }));
}

// Platform-wide leaderboard: every judged submission across every
// hackathon, ranked together by the same average-score logic used
// per-hackathon. Only submissions that have been judged appear here
// (an unjudged score isn't comparable to a judged one).
export function globalLeaderboard() {
  const rows = cache.hackathons.flatMap((h) =>
    leaderboardFor(h.id)
      .filter((r) => r.avgScore != null)
      .map((r) => ({ ...r, hackathon: h }))
  );
  rows.sort((a, b) => {
    if (b.avgScore !== a.avgScore) return b.avgScore - a.avgScore;
    return b.judgeCount - a.judgeCount;
  });
  return rows.map((row, i) => ({ ...row, rank: i + 1 }));
}

// Every judge's evaluation of one submission, plus the averages — what the leaderboard shows
// when you open a row. Judges who were assigned but haven't scored yet are listed as pending.
export function judgeBreakdownFor(submissionId) {
  const sub = cache.submissions.find((s) => s.id === submissionId);
  const evals = evaluationsForSubmission(submissionId);
  const base = cache.scoringCriteria || [];
  // Scores are stored by criterion id; keep columns for any id used even if the rubric changed later.
  const columns = base.map((c) => ({ id: c.id, name: c.name, max: c.weight }));
  evals.forEach((ev) => {
    Object.keys(ev.scores || {}).forEach((id) => {
      if (!columns.some((c) => c.id === id)) columns.push({ id, name: id, max: null });
    });
  });
  // Falls back to the name saved with the evaluation, so results stay readable even if the account is gone.
  const nameOf = (email, saved) => {
    const u = cache.users.find((x) => (x.email || "").toLowerCase() === (email || "").toLowerCase());
    return u?.fullName || u?.name || saved || email;
  };
  const scoreOf = (ev, id) => {
    const v = ev.scores && ev.scores[id] != null ? ev.scores[id] : ev[id];
    return v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v);
  };
  const rows = evals
    .map((ev) => ({
      judgeEmail: ev.judgeEmail,
      judgeName: nameOf(ev.judgeEmail, ev.judgeName),
      scores: Object.fromEntries(columns.map((c) => [c.id, scoreOf(ev, c.id)])),
      total: totalForEvaluation(ev),
      feedback: ev.feedback || "",
    }))
    .sort((a, b) => a.judgeName.localeCompare(b.judgeName));
  const mean = (nums) => (nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null);
  const averages = {
    perCriterion: Object.fromEntries(columns.map((c) => [c.id, mean(rows.map((r) => r.scores[c.id]).filter((v) => v != null))])),
    total: mean(rows.map((r) => r.total)),
  };
  // All judges' totals added together (the leaderboard still ranks by the average, which stays fair
  // when projects were scored by different numbers of judges).
  const combined = rows.length ? rows.reduce((t, r) => t + r.total, 0) : null;
  const done = new Set(rows.map((r) => (r.judgeEmail || "").toLowerCase()));
  const pending = sub
    ? judgesForHackathon(sub.hackathonId).filter((e) => !done.has((e || "").toLowerCase())).map(nameOf)
    : [];
  return { columns, rows, averages, combined, pending, maxTotal: columns.reduce((t, c) => t + (c.max || 0), 0) || null };
}

// ---------- Reports (for organizers) ----------
// Per-hackathon performance report: team/submission counts, judging
// progress, and score statistics, all derived from data already in cache.
export function performanceReport(hackathonId) {
  const hackathon = getHackathon(hackathonId);
  const teams = submissionsForHackathon(hackathonId); // one submission == one team's entry
  const registrations = cache.registrations.filter((r) => r.hackathonId === hackathonId);
  const board = leaderboardFor(hackathonId);
  const judgedScores = board.filter((r) => r.avgScore != null).map((r) => r.avgScore);

  const evaluatedCount = teams.filter((t) => t.status === "Evaluated").length;

  return {
    hackathon,
    teamsCount: teams.length,
    participantsCount: registrations.length,
    evaluatedCount,
    pendingCount: teams.length - evaluatedCount,
    judgesAssigned: (judgesForHackathon(hackathonId) || []).length,
    mentorAssigned: !!mentorForHackathon(hackathonId),
    averageScore: judgedScores.length ? judgedScores.reduce((a, b) => a + b, 0) / judgedScores.length : null,
    highestScore: judgedScores.length ? Math.max(...judgedScores) : null,
    lowestScore: judgedScores.length ? Math.min(...judgedScores) : null,
    leaderboard: board,
    feedback: feedbackSummary(hackathonId),
  };
}

// Platform-wide statistical report across every hackathon.
// opts: { category: "" | name, status: "all" | "active" | "archived", from: "YYYY-MM-DD", to: "YYYY-MM-DD" }.
// A hackathon is in the period if any of its days falls between `from` and `to` (both optional).
// Organizers are always limited to their own categories; admins see everything.
export function platformReport({ category = "", status = "all", from = "", to = "" } = {}) {
  const hackathons = manageableHackathons().filter((h) =>
    (!category || hackathonCategories(h).includes(category)) &&
    (status === "all" || (status === "archived") === isArchived(h)) &&
    inPeriod(h, from, to)
  );
  const perHackathon = hackathons.map((h) => performanceReport(h.id));

  const totalTeams = perHackathon.reduce((s, r) => s + r.teamsCount, 0);
  const totalEvaluated = perHackathon.reduce((s, r) => s + r.evaluatedCount, 0);
  const allAverages = perHackathon.map((r) => r.averageScore).filter((v) => v != null);
  const totalPositive = perHackathon.reduce((s, r) => s + r.feedback.positive, 0);
  const totalNeutral = perHackathon.reduce((s, r) => s + r.feedback.neutral, 0);
  const totalNegative = perHackathon.reduce((s, r) => s + r.feedback.negative, 0);
  const totalFeedback = perHackathon.reduce((s, r) => s + r.feedback.count, 0);

  return {
    hackathonCount: hackathons.length,
    userCount: cache.users.length,
    participantCount: cache.users.filter((u) => u.role === "participant").length,
    judgeCount: cache.users.filter((u) => u.role === "judge").length,
    mentorCount: cache.users.filter((u) => u.role === "mentor").length,
    organizerCount: cache.users.filter((u) => u.role === "organizer").length,
    totalTeams,
    totalEvaluated,
    totalPending: totalTeams - totalEvaluated,
    totalRegistrations: perHackathon.reduce((s, r) => s + r.participantsCount, 0),
    evaluationCompletionRate: totalTeams ? totalEvaluated / totalTeams : 0,
    platformAverageScore: allAverages.length ? allAverages.reduce((a, b) => a + b, 0) / allAverages.length : null,
    totalFeedback,
    sentimentBreakdown: { positive: totalPositive, neutral: totalNeutral, negative: totalNegative },
    perHackathon,
  };
}

// Does any day of the hackathon fall inside [from, to]? Empty bounds are open-ended.
export function inPeriod(h, from = "", to = "") {
  if (!from && !to) return true;
  const start = h?.startDate || "";
  const end = h?.endDate || start;
  if (!start) return false;
  if (from && end < from) return false;
  if (to && start > to) return false;
  return true;
}

// ---------- User status (admin) ----------
export function getUserStatus(email) {
  return cache.users.find((u) => u.email === email)?.status || "Active";
}
export function setUserStatus(email, status) {
  cache.users = cache.users.map((u) => u.email === email ? { ...u, status } : u);
  api.patch(`/api/users/${encodeURIComponent(email)}/status`, { status })
    .catch(() => refreshUsers());
}
export function getUsersWithStatus() {
  return cache.users.map((u) => ({ ...u, status: u.status || "Active" }));
}
export function setOrganizerCategories(email, categories) {
  cache.users = cache.users.map((u) => u.email === email ? { ...u, categories } : u);
  return api.put(`/api/users/${encodeURIComponent(email)}/categories`, { categories }).catch((e) => { refreshUsers(); throw e; });
}
// A judge who has already scored projects can't be deleted (block the account instead).
export function deleteUser(email) {
  const u = cache.users.find((x) => x.email === email);
  const n = u?.role === "judge" ? judgeEvaluationCount(email) : 0;
  if (n > 0) return Promise.reject(new Error(`This judge has already evaluated ${n} project${n === 1 ? "" : "s"} and can't be deleted. You can block the account instead.`));
  const before = cache.users;
  cache.users = cache.users.filter((x) => x.email !== email);
  return api.del(`/api/users/${encodeURIComponent(email)}`).catch((e) => { cache.users = before; refreshUsers(); throw e; });
}

// ---------- Users summary (admin) ----------
// Everything the admin "Users Summary" page shows, derived from the cache.
export function usersSummary() {
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const ROLES = ["participant", "organizer", "judge", "mentor", "admin"];
  const STATUSES = ["Active", "Pending", "Blocked", "Rejected"];
  const users = cache.users.map((u) => ({ ...u, status: u.status || "Active" }));
  const lc = (e) => (e || "").toLowerCase();

  const byRole = ROLES.map((role) => {
    const list = users.filter((u) => u.role === role);
    const row = { role, total: list.length };
    STATUSES.forEach((st) => { row[st] = list.filter((u) => u.status === st).length; });
    return row;
  });
  const byStatus = {};
  STATUSES.forEach((st) => { byStatus[st] = users.filter((u) => u.status === st).length; });

  const signupsSince = (days) => users.filter((u) => u.createdAt && now - u.createdAt <= days * DAY).length;
  const recent = users.filter((u) => u.createdAt).sort((a, b) => b.createdAt - a.createdAt).slice(0, 8);

  const participants = users.filter((u) => u.role === "participant");
  const joined = new Set(cache.registrations.map((r) => lc(r.participantEmail)));
  const submitted = new Set(cache.submissions.map((s) => lc(s.participantEmail)));
  const participantsJoined = participants.filter((u) => joined.has(lc(u.email))).length;
  const participantsSubmitted = participants.filter((u) => submitted.has(lc(u.email))).length;

  const judgeEmails = new Set(cache.assignments.filter(isAcceptedJudge).map((a) => lc(a.judgeEmail)).filter(Boolean));
  const mentorEmails = new Set(cache.mentorAssignments.map((a) => lc(a.mentorEmail)).filter(Boolean));
  const activeOf = (role) => users.filter((u) => u.role === role && u.status === "Active");
  const judgesUnassigned = activeOf("judge").filter((u) => !judgeEmails.has(lc(u.email)));
  const mentorsUnassigned = activeOf("mentor").filter((u) => !mentorEmails.has(lc(u.email)));

  const organizers = users.filter((u) => u.role === "organizer");
  const covered = new Set(organizers.filter((u) => u.status === "Active").flatMap((u) => u.categories || []));
  const uncoveredCategories = getCategories().filter((c) => !covered.has(c));

  return {
    total: users.length,
    byRole,
    byStatus,
    pending: users.filter((u) => u.status === "Pending"),
    signups7: signupsSince(7),
    signups30: signupsSince(30),
    recent,
    participants: {
      total: participants.length,
      joined: participantsJoined,
      submitted: participantsSubmitted,
      inactive: participants.length - participantsJoined,
    },
    judgesUnassigned,
    mentorsUnassigned,
    organizers,
    uncoveredCategories,
  };
}

// ---------- Stats ----------
export function stats() {
  const scoped = manageableHackathons();
  const ids = new Set(scoped.map((h) => h.id));
  const hackCount = scoped.length;
  const subCount = cache.submissions.filter((s) => ids.has(s.hackathonId)).length;
  const partCount = isAdmin()
    ? cache.users.filter((u) => u.role === "participant").length
    : new Set(cache.registrations.filter((r) => ids.has(r.hackathonId)).map((r) => r.participantEmail)).size;
  const userCount = cache.users.length;
  return { hackCount, subCount, partCount, userCount };
}

// ---------- Questions / Mentor Q&A ----------
export function getQuestions(hackathonId) {
  return hackathonId ? cache.questions.filter((q) => q.hackathonId === hackathonId) : cache.questions.slice();
}
export function askQuestion(hackathonId, question) {
  const me = currentUser();
  if (!me) throw new Error("Login required.");
  if (!question.trim()) throw new Error("Question cannot be empty.");
  if (question.length > 500) throw new Error("Question is too long (max 500 chars).");
  const payload = {
    hackathonId,
    askerEmail: me.email,
    askerName: me.fullName || me.name,
    question: question.trim(),
  };
  const temp = { ...payload, id: "tmp-" + Math.random(), createdAt: Date.now() };
  cache.questions.push(temp);
  api.post("/api/questions", payload).then((row) => {
    const i = cache.questions.findIndex((q) => q.id === temp.id);
    if (i >= 0) cache.questions[i] = row;
  }).catch(() => refreshQuestions());
  return temp;
}
export function answerQuestion(questionId, answer, role = "mentor", overrideAnswerer) {
  const me = currentUser();
  const patch = {
    answer: (answer || "").trim(),
    answererEmail: overrideAnswerer?.email || me?.email || "ai@smarthack",
    answererName: overrideAnswerer?.name || me?.fullName || me?.name || "SmartHack AI",
    answererRole: role,
    answeredAt: Date.now(),
  };
  cache.questions = cache.questions.map((q) => q.id === questionId ? { ...q, ...patch } : q);
  api.patch(`/api/questions/${questionId}`, patch).catch(() => refreshQuestions());
}
export function questionsForMentor() {
  const me = currentUser();
  if (!me) return [];
  const m = me.email.trim().toLowerCase();
  const myHackIds = new Set(
    cache.mentorAssignments.filter((a) => (a.mentorEmail || "").toLowerCase() === m).map((a) => a.hackathonId)
  );
  return cache.questions.filter((q) => myHackIds.has(q.hackathonId));
}


// ---------- Teams ----------
export async function refreshTeams() {
  try { cache.teams = await api.get("/api/teams"); } catch {}
}
export async function refreshTeamInvites() {
  try { cache.teamInvites = currentUser() ? await api.get("/api/team-invites") : []; } catch {}
}
export function teamsForHackathon(hackathonId) {
  return cache.teams.filter((t) => t.hackathonId === hackathonId);
}
export function myTeamFor(hackathonId, email) {
  const me = (email || currentUser()?.email || "").toLowerCase();
  if (!me) return undefined;
  return cache.teams.find((t) => t.hackathonId === hackathonId && (t.members || []).includes(me));
}
export function teamLimits(hackathonId) {
  return teamLimitsFor(getHackathon(hackathonId));
}
// Pending invites: the ones addressed to me, and the ones my team has sent out.
export function invitesForMe() {
  const me = (currentUser()?.email || "").toLowerCase();
  return cache.teamInvites.filter((i) => i.status === "pending" && i.email === me);
}
export function invitesSentBy(teamId) {
  return cache.teamInvites.filter((i) => i.status === "pending" && i.teamId === teamId);
}
// Is the team frozen? (judging has started on its project, or the hackathon is archived)
export function teamLockReason(team) {
  if (!team) return null;
  if (isArchived(getHackathon(team.hackathonId))) return "This hackathon has ended — teams are locked.";
  const h = getHackathon(team.hackathonId);
  if (h?.startDate && h.startDate > todayStr()) return null; // judging can't have begun before the hackathon starts
  const sub = cache.submissions.find((s) => s.teamId === team.id);
  if (sub && evaluationCountForSubmission(sub.id) > 0) return "Judging has started for your project — the team is locked.";
  return null;
}
// Is my team allowed to submit for this hackathon? ok=false → `problem` says why.
export function teamStatus(hackathonId) {
  const limits = teamLimits(hackathonId);
  const team = myTeamFor(hackathonId);
  if (team) {
    const problem = teamSizeProblem(team.members.length, limits);
    return { team, limits, count: team.members.length, ok: !problem, problem };
  }
  if (limits.min > 1) {
    return { team: null, limits, count: 0, ok: false, problem: `This hackathon needs teams of ${limits.min}–${limits.max}. Create or join a team first.` };
  }
  return { team: null, limits, count: 1, ok: true, problem: null };
}
const afterTeamChange = async (...extra) => { await Promise.all([refreshTeams(), refreshTeamInvites(), ...extra]); };
export async function createTeam(hackathonId, name, isOpen = true) {
  const row = await api.post("/api/teams", { hackathonId, name, isOpen });
  await afterTeamChange();
  return row;
}
export async function joinTeam(teamId) {
  const row = await api.post(`/api/teams/${teamId}/join`);
  await afterTeamChange();
  return row;
}
export async function leaveTeam(teamId) {
  const res = await api.post(`/api/teams/${teamId}/leave`);
  await afterTeamChange();
  return res;
}
export async function disbandTeam(teamId) {
  await api.del(`/api/teams/${teamId}`);
  await afterTeamChange();
}
export async function removeTeamMember(teamId, email) {
  await api.del(`/api/teams/${teamId}/members/${encodeURIComponent(email)}`);
  await afterTeamChange();
}
export async function setTeamOpen(teamId, isOpen) {
  await api.patch(`/api/teams/${teamId}`, { isOpen });
  await afterTeamChange();
}
export async function inviteToTeam(teamId, email) {
  const row = await api.post(`/api/teams/${teamId}/invite`, { email });
  await afterTeamChange();
  return row;
}
// Organizer / admin team management.
export async function managerUpdateTeam(teamId, patch) {
  const row = await api.patch(`/api/manage/teams/${teamId}`, patch);
  await afterTeamChange();
  return row;
}
export async function managerAddMember(teamId, email) {
  const row = await api.post(`/api/manage/teams/${teamId}/members`, { email });
  await afterTeamChange();
  return row;
}
export async function managerRemoveMember(teamId, email) {
  await api.del(`/api/manage/teams/${teamId}/members/${encodeURIComponent(email)}`);
  await afterTeamChange();
}
export async function managerDisbandTeam(teamId) {
  await api.del(`/api/manage/teams/${teamId}`);
  await afterTeamChange();
}
export async function cancelTeamInvite(inviteId) {
  await api.del(`/api/team-invites/${inviteId}`);
  await afterTeamChange();
}
export async function respondToInvite(inviteId, accept, { confirmOverlap = false } = {}) {
  const url = `/api/team-invites/${inviteId}/${accept ? "accept" : "decline"}`;
  const res = confirmOverlap ? await api.post(url, { confirmOverlap: true }) : await api.post(url);
  await afterTeamChange(refreshRegistrations());
  return res;
}


// ═════════════════════════════════════════════════════════════════════════════
//  Member 1 — Hackathon status, admin summary, team search
// ═════════════════════════════════════════════════════════════════════════════
export const statusOf = (h) => hackathonStatus(h, todayStr());
export const categoriesOf = (h) => hackathonCategories(h);
export const closingDateOf = (h) => effectiveClosingDate(h);
export const isReadyToClose = (h) => readyToClose(h, todayStr());
export const STATUS_STYLES = {
  Upcoming: "bg-blue-100 text-blue-800 border-blue-300",
  Ongoing: "bg-green-100 text-green-800 border-green-300",
  Ended: "bg-gray-100 text-gray-700 border-gray-300",
  Closed: "bg-purple-100 text-purple-800 border-purple-300",
};

// Everything the admin dashboard's "Hackathon summary" shows. Deleted hackathons are left out.
export function hackathonSummary() {
  const list = manageableHackathons().filter((h) => h.archivedReason !== "deleted");
  const by = { Upcoming: [], Ongoing: [], Ended: [] };
  list.forEach((h) => by[statusOf(h)].push(h));
  const byDate = (a, b) => (a.startDate || "").localeCompare(b.startDate || "");
  const ids = new Set(list.map((h) => h.id));
  const subs = cache.submissions.filter((s) => ids.has(s.hackathonId));
  const judged = subs.filter((s) => s.status === "Evaluated").length;
  return {
    total: list.length,
    upcoming: by.Upcoming.sort(byDate),
    ongoing: by.Ongoing.sort(byDate),
    ended: by.Ended.sort((a, b) => byDate(b, a)),
    closed: list.filter((h) => h.closed).length,
    readyToClose: list.filter(isReadyToClose).sort((a, b) => closingDateOf(a).localeCompare(closingDateOf(b))),
    awaitingClosingDate: by.Ended.filter((h) => !h.closed && !isReadyToClose(h)),
    withoutJudges: list.filter((h) => statusOf(h) !== "Ended" && !judgesForHackathon(h.id).length),
    withoutMentor: list.filter((h) => statusOf(h) !== "Ended" && !mentorForHackathon(h.id)),
    registrations: cache.registrations.filter((r) => ids.has(r.hackathonId)).length,
    teams: cache.teams.filter((t) => ids.has(t.hackathonId)).length,
    submissions: subs.length,
    judged,
    byCategory: getCategories().map((c) => ({ category: c, count: list.filter((h) => hackathonCategories(h).includes(c)).length })).filter((r) => r.count),
  };
}

// Admin/organizer: find teams by name across every hackathon they manage.
export function searchTeams(query = "", { hackathonId = "", status = "all" } = {}) {
  const q = query.trim().toLowerCase();
  const allowed = new Set(manageableHackathons().map((h) => h.id));
  return cache.teams
    .filter((t) => allowed.has(t.hackathonId))
    .filter((t) => !hackathonId || t.hackathonId === hackathonId)
    .filter((t) => !q || (t.name || "").toLowerCase().includes(q))
    .map((t) => {
      const hackathon = getHackathon(t.hackathonId);
      const submission = cache.submissions.find((s) => s.teamId === t.id) || null;
      return { team: t, hackathon, submission, phase: hackathon ? statusOf(hackathon) : "Ended" };
    })
    .filter((r) => status === "all" || r.phase === status)
    .sort((a, b) => {
      // Exact/prefix matches first, then alphabetical.
      const rank = (r) => (q && r.team.name.toLowerCase() === q ? 0 : q && r.team.name.toLowerCase().startsWith(q) ? 1 : 2);
      return rank(a) - rank(b) || a.team.name.localeCompare(b.team.name);
    });
}

// ═════════════════════════════════════════════════════════════════════════════
//  Member 2 — Judges by specialization, assignment monitoring
// ═════════════════════════════════════════════════════════════════════════════
const userByEmail = (email) => cache.users.find((u) => (u.email || "").toLowerCase() === (email || "").toLowerCase());
export const specializationsOf = (email) => userByEmail(email)?.specializations || [];
// A user's categories as the server has them now (the login session may be older).
export const userCategoriesOf = (email) => userByEmail(email)?.categories || [];

// Active judges allowed on this hackathon (assigned to one of its categories): more shared
// categories first, then specialization matches, then the lightest workload.
export function rankedJudgesFor(hackathonId) {
  const h = getHackathon(hackathonId);
  const activeIds = new Set(cache.hackathons.filter((x) => !isArchived(x)).map((x) => x.id));
  const load = (email) => cache.assignments.filter((a) => activeIds.has(a.hackathonId) && a.status !== "declined" && (a.judgeEmail || "").toLowerCase() === email.toLowerCase()).length;
  return cache.users
    .filter((u) => u.role === "judge" && (u.status || "Active") === "Active")
    .map((u) => ({ user: u, categories: sharedCategoriesWith(u, h), matches: specializationMatches(u.specializations, h), load: load(u.email) }))
    .filter((r) => r.categories.length)
    .sort((a, b) => b.categories.length - a.categories.length || b.matches.length - a.matches.length || a.load - b.load || (a.user.fullName || "").localeCompare(b.user.fullName || ""));
}
export async function autoAssignJudges(hackathonId, count = 3) {
  const out = await api.post(`/api/hackathons/${hackathonId}/auto-assign-judges`, { count });
  await refreshAssignments();
  return out;
}

// One row per hackathon: its judges, their specialization fit and how far judging has got.
export function judgeAssignmentOverview() {
  return manageableHackathons()
    .filter((h) => h.archivedReason !== "deleted")
    .map((h) => {
      const subs = submissionsForHackathon(h.id);
      const judges = judgesForHackathon(h.id).map((email) => {
        const u = userByEmail(email);
        const done = subs.filter((s) => cache.evaluations.some((e) => e.submissionId === s.id && (e.judgeEmail || "").toLowerCase() === email.toLowerCase())).length;
        return {
          email, name: u?.fullName || u?.name || email, status: u?.status || "Deleted",
          categories: u?.categories || [], specializations: u?.specializations || [],
          matches: sharedCategoriesWith(u, h), done, total: subs.length,
        };
      });
      const requests = judgeRequestsForHackathon(h.id);
      const describe = (a) => {
        const u = userByEmail(a.judgeEmail);
        return { id: a.id, email: a.judgeEmail, name: u?.fullName || u?.name || a.judgeEmail, reason: a.declineReason || "", at: a.respondedAt || a.requestedAt };
      };
      const totalNeeded = subs.length * judges.length;
      const totalDone = judges.reduce((s, j) => s + j.done, 0);
      return {
        hackathon: h, phase: statusOf(h), judges, submissions: subs.length,
        pending: requests.filter((a) => a.status === "pending").map(describe),
        declined: requests.filter((a) => a.status === "declined").map(describe),
        progress: totalNeeded ? totalDone / totalNeeded : null,
        unjudged: subs.filter((s) => !cache.evaluations.some((e) => e.submissionId === s.id)).length,
        // judges outside the hackathon's categories (assigned before category rules, or since moved)
        mismatched: judges.filter((j) => !j.matches.length).length,
      };
    })
    .sort((a, b) => ["Ongoing", "Upcoming", "Ended"].indexOf(a.phase) - ["Ongoing", "Upcoming", "Ended"].indexOf(b.phase) || (a.hackathon.startDate || "").localeCompare(b.hackathon.startDate || ""));
}
export async function updateSpecializations(email, specializations) {
  const row = await api.patch(`/api/users/${encodeURIComponent(email)}/profile`, { specializations });
  cache.users = cache.users.map((u) => ((u.email || "").toLowerCase() === email.toLowerCase() ? { ...u, ...row } : u));
  return row;
}

// ═════════════════════════════════════════════════════════════════════════════
//  Member 2 — Mentor communication & history
// ═════════════════════════════════════════════════════════════════════════════
export const fetchMentorMessages = (hackathonId) => api.get(`/api/mentor-messages?hackathonId=${encodeURIComponent(hackathonId)}`);

const readAsDataUrl = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(new Error(`Couldn't read "${file.name}".`));
  r.readAsDataURL(file);
});
// Posts a message, uploads each file separately, then publishes it.
// onProgress(doneFiles, totalFiles) is called after each upload.
export async function postMentorMessage(hackathonId, text, files = [], onProgress = () => {}) {
  if (files.length > MENTOR_MAX_FILES) throw new Error(`Attach at most ${MENTOR_MAX_FILES} files.`);
  for (const f of files) { const p = validateMentorFileMeta(f.name, f.size); if (p) throw new Error(p); }
  let msg = await api.post("/api/mentor-messages", { hackathonId, text, files: files.map((f) => ({ name: f.name, size: f.size })) });
  if (!files.length) return msg;
  const failed = [];
  for (let i = 0; i < files.length; i++) {
    try {
      msg = await api.post(`/api/mentor-messages/${msg.id}/files`, { name: files[i].name, data: await readAsDataUrl(files[i]) });
    } catch (e) { failed.push(`${files[i].name}: ${e.message}`); }
    onProgress(i + 1, files.length);
  }
  if (failed.length === files.length && !text.trim()) {
    await api.del(`/api/mentor-messages/${msg.id}`).catch(() => {});
    throw new Error(`Nothing was shared. ${failed.join(" ")}`);
  }
  msg = await api.post(`/api/mentor-messages/${msg.id}/publish`);
  if (failed.length) { const e = new Error(`Posted, but some files didn't upload: ${failed.join(" ")}`); e.partial = true; e.message_ = msg; throw e; }
  return msg;
}
export const downloadMentorFile = (att) => api.download(`/api/mentor-files/${att.fileId}`, att.name);
export const deleteMentorMessage = (id) => api.del(`/api/mentor-messages/${id}`);
export const searchMentors = (q = "") => api.get(`/api/mentors?q=${encodeURIComponent(q)}`);
export const mentorHistory = (email) => api.get(`/api/mentors/${encodeURIComponent(email)}/history`);
export const searchJudges = (q = "") => api.get(`/api/judges?q=${encodeURIComponent(q)}`);
export const judgeHistory = (email) => api.get(`/api/judges/${encodeURIComponent(email)}/history`);

// One row per hackathon: its mentor, whether the mentor's categories fit, and how the
// participants' Q&A is going. Mirrors judgeAssignmentOverview() for the Mentor Assignments page.
const isRealQuestion = (q) => q.type !== "mentor_message" && (q.question || "").trim();
export function mentorAssignmentOverview() {
  return manageableHackathons()
    .filter((h) => h.archivedReason !== "deleted")
    .map((h) => {
      const email = mentorForHackathon(h.id);
      const u = email ? userByEmail(email) : null;
      const mentor = email ? {
        email, name: u?.fullName || u?.name || email, status: u?.status || "Deleted",
        categories: u?.categories || [], matches: sharedCategoriesWith(u, h),
      } : null;
      const questions = cache.questions.filter((q) => q.hackathonId === h.id && isRealQuestion(q));
      const unanswered = questions.filter((q) => !(q.answer || "").trim()).length;
      const byMentor = email ? cache.questions.filter((q) => q.hackathonId === h.id && (q.answererEmail || "").toLowerCase() === email.toLowerCase()).length : 0;
      return {
        hackathon: h, phase: statusOf(h), mentor,
        questions: questions.length, unanswered, answeredByMentor: byMentor,
        mismatched: !!mentor && !mentor.matches.length,
        inactive: !!mentor && mentor.status !== "Active",
        eligible: eligibleMentorsFor(h.id),
      };
    })
    .sort((a, b) => ["Ongoing", "Upcoming", "Ended"].indexOf(a.phase) - ["Ongoing", "Upcoming", "Ended"].indexOf(b.phase) || (a.hackathon.startDate || "").localeCompare(b.hackathon.startDate || ""));
}

// ═════════════════════════════════════════════════════════════════════════════
//  Member 3 — Closing hackathons & certificates
// ═════════════════════════════════════════════════════════════════════════════
export const closePreview = (id) => api.get(`/api/hackathons/${id}/close-preview`);
export async function closeHackathon(id, { confirm = false } = {}) {
  const out = await api.post(`/api/hackathons/${id}/close`, { confirm });
  if (out?.hackathon) cache.hackathons = cache.hackathons.map((h) => (h.id === id ? out.hackathon : h));
  return out;
}
export const myCertificates = () => api.get("/api/certificates");
export const hackathonCertificates = (hackathonId) => api.get(`/api/certificates?all=1&hackathonId=${encodeURIComponent(hackathonId)}`);
export const downloadCertificate = (c) => api.download(`/api/certificates/${c.id}/pdf`, "certificate.pdf");
export const resendCertificate = (id) => api.post(`/api/certificates/${id}/resend`);
export const verifyCertificate = (code) => api.get(`/api/certificates/verify/${encodeURIComponent(code.trim())}`);
