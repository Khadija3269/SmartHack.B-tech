// Pure validation rules shared by the API and the React client.
//
// IMPORTANT: this exact file lives in two places and must stay identical:
//   server/validation.js            (authoritative — enforced by the API)
//   client/src/lib/validation.js    (same rules, used for instant form feedback)
// It has no imports on purpose, so it runs unchanged in Node and in the browser.

// ───────────────────────── Dates & times ─────────────────────────
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

// "YYYY-MM-DD" in local time (what <input type="date"> produces).
export const localDateStr = (d = new Date()) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

// A real calendar date, not just something shaped like one ("2026-02-31" is rejected).
export function isValidDateStr(s) {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function isValidDateTimeStr(s) {
  if (typeof s !== "string" || !DATETIME_RE.test(s)) return false;
  if (!isValidDateStr(s.slice(0, 10))) return false;
  const [hh, mm] = s.slice(11, 16).split(":").map(Number);
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59;
}

// Do two inclusive date ranges ("YYYY-MM-DD" strings) share at least one day?
export const rangesOverlap = (aStart, aEnd, bStart, bEnd) =>
  !!(aStart && aEnd && bStart && bEnd) && aStart <= bEnd && bStart <= aEnd;

// Number of calendar days in an inclusive range (2026-03-01 → 2026-03-03 = 3).
export function inclusiveDays(start, end) {
  const [y1, m1, d1] = start.split("-").map(Number);
  const [y2, m2, d2] = end.split("-").map(Number);
  const a = Date.UTC(y1, m1 - 1, d1);
  const b = Date.UTC(y2, m2 - 1, d2);
  return Math.round((b - a) / 86400000) + 1;
}

// A "YYYY-MM-DD" deadline runs through the END of that day (local time).
export function deadlinePassed(dateStr, now = new Date()) {
  if (!isValidDateStr(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  return now.getTime() > new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
}

// Hours mentioned in a free-text duration ("48 Hours", "36h", "2 days"), or null.
export function parseDurationHours(text) {
  const s = String(text || "").toLowerCase();
  let m = s.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/);
  if (m) return Number(m[1]);
  m = s.match(/(\d+(?:\.\d+)?)\s*days?\b/);
  if (m) return Number(m[1]) * 24;
  return null;
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return localDateStr(new Date(y, m - 1, d + n));
}

// The earliest dates, on or after the requested start (never in the past), where an event of the same
// length doesn't overlap any of `others` (pass the hackathons it could clash with: same location or a shared category).
export function suggestFreeSlot(startDate, endDate, others = [], today = localDateStr()) {
  if (!isValidDateStr(startDate) || !isValidDateStr(endDate) || endDate < startDate) return null;
  const length = inclusiveDays(startDate, endDate);
  const active = others.filter((o) => o && !o.archived && isValidDateStr(o.startDate) && isValidDateStr(o.endDate));
  let start = startDate < today ? today : startDate;
  for (let i = 0; i <= active.length + 1; i++) {
    const end = addDays(start, length - 1);
    const blocker = active.find((o) => rangesOverlap(start, end, o.startDate, o.endDate));
    if (!blocker) return { startDate: start, endDate: end };
    start = addDays(blocker.endDate, 1);
  }
  return null;
}

// ───────────────────────── Team size ─────────────────────────
// Understands "2–5 members", "2-5", "2 to 5", "up to 4", "max 6", "min 2", "4".
// Returns { min, max } or null when it can't be read.
export const TEAM_SIZE_FALLBACK = { min: 1, max: 10 };

export function parseTeamSize(text) {
  const s = String(text || "").toLowerCase().replace(/members?|people|persons?|participants?/g, " ");
  let m = s.match(/(\d+)\s*(?:[-–—~]|to)\s*(\d+)/);
  if (m) return { min: Number(m[1]), max: Number(m[2]) };
  m = s.match(/(?:up\s*to|max(?:imum)?|at\s*most|≤)\s*(\d+)/);
  if (m) return { min: 1, max: Number(m[1]) };
  m = s.match(/(?:min(?:imum)?|at\s*least|≥)\s*(\d+)/);
  if (m) return { min: Number(m[1]), max: Math.max(Number(m[1]), TEAM_SIZE_FALLBACK.max) };
  // A single number ("5 members") is the team-size LIMIT: teams may have anywhere from 1 up to that many.
  m = s.match(/^\s*(\d+)\s*$/);
  if (m) return { min: 1, max: Number(m[1]) };
  return null;
}

// The team limits a hackathon enforces (falls back gracefully for legacy free-text values).
// The written team size is the source of truth, so what the organizer typed ("5 members") is the limit.
export function teamLimitsFor(hackathon) {
  const parsed = parseTeamSize(hackathon?.teamSize);
  if (parsed && parsed.min >= 1 && parsed.max >= parsed.min) return parsed;
  const lo = Number(hackathon?.minTeamSize);
  const hi = Number(hackathon?.maxTeamSize);
  if (lo >= 1 && hi >= lo) return { min: lo, max: hi };
  return { ...TEAM_SIZE_FALLBACK };
}

// Is a team of `count` people acceptable for this hackathon? → null if fine, else a reason.
export function teamSizeProblem(count, limits) {
  if (count < limits.min) {
    const need = limits.min - count;
    return `This hackathon needs teams of ${limits.min}–${limits.max}. Your team has ${count} — add ${need} more member${need === 1 ? "" : "s"}.`;
  }
  if (count > limits.max) return `This hackathon allows at most ${limits.max} members per team (yours has ${count}).`;
  return null;
}

// ───────────────────────── Hackathon policies (Member 1) ─────────────────────────
export const MAX_CATEGORIES = 3;
export const MAX_CLOSING_DAYS_AFTER_END = 30;

// Shown on the Create Hackathon page. Every rule here is enforced by validateHackathon()
// (and therefore by the API), so the list is the single source of truth for what's allowed.
export const HACKATHON_POLICIES = [
  "Name, location and description are required; the name is unique for a given start date.",
  "Start and end dates can't be in the past, and the end date can't be before the start date.",
  "The duration must fit between the start and end dates.",
  "The submission deadline (if set) must fall between the start and end dates.",
  `A closing date is required, on or after the end date and at most ${MAX_CLOSING_DAYS_AFTER_END} days later.`,
  `Choose 1 to ${MAX_CATEGORIES} categories; organizers can only use categories assigned to them.`,
  "Team size must be readable (e.g. “2–5 members”), at least 1 and at most 50.",
  "Timeline milestones must have a name and a date/time inside the event, with no two at the same time.",
  "Hackathons can run at the same time only if they differ in both location and category: overlapping dates with the same location or a shared category is a clash.",
];

// ───────────────────────── Hackathon status (Member 1 / Member 3) ─────────────────────────
// Phase on a given day: "Upcoming" (not started), "Ongoing" (today is inside the event) or "Ended".
export function hackathonStatus(h, today = localDateStr()) {
  if (!h) return "Ended";
  if (h.closed) return "Ended";
  if (isValidDateStr(h.startDate) && h.startDate > today) return "Upcoming";
  if (isValidDateStr(h.endDate) && h.endDate >= today) return "Ongoing";
  return "Ended";
}
// The closing date to use: the stored one, or the end date for hackathons created before
// closing dates existed.
export const effectiveClosingDate = (h) => (h && (h.closingDate || h.endDate)) || "";
// Has this hackathon reached its closing date without being closed yet? (Deleted ones never do.)
export function readyToClose(h, today = localDateStr()) {
  if (!h || h.closed || h.archivedReason === "deleted") return false;
  const c = effectiveClosingDate(h);
  return isValidDateStr(c) && c <= today;
}
// All of a hackathon's categories, primary first (older records only have `category`).
export function hackathonCategories(h) {
  const list = [h?.category, ...(Array.isArray(h?.categories) ? h.categories : [])].filter(Boolean);
  const seen = new Set();
  return list.filter((c) => { const k = c.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

// ───────────────────────── Judge specialization (Member 2) ─────────────────────────
// Which of a judge's/mentor's specializations fit this hackathon — compared with its
// categories, theme and title (case-insensitive, either side containing the other).
export function specializationMatches(specializations, hackathon) {
  const targets = [...hackathonCategories(hackathon), hackathon?.theme, hackathon?.title]
    .map((t) => String(t || "").toLowerCase().trim()).filter(Boolean);
  return (Array.isArray(specializations) ? specializations : []).filter((sp) => {
    const s = String(sp || "").toLowerCase().trim();
    if (s.length < 2) return false;
    return targets.some((t) => t === s || t.includes(s) || (s.length >= 3 && s.includes(t) && t.length >= 2));
  });
}

// ───────────────────────── Hackathon form ─────────────────────────
const norm = (s) => (s || "").toString().trim().toLowerCase().replace(/\s+/g, " ");

// Validates a hackathon (create or edit). Returns a list of human-readable problems
// (empty list = valid).
//   input    – the full hackathon as it would be saved (existing values merged with edits)
//   existing – the stored hackathon when editing (so untouched legacy values aren't re-judged)
//   others   – every OTHER hackathon, used to detect clashes
//   today    – "YYYY-MM-DD", injectable for tests
export function validateHackathon(input, { existing = null, others = [], today = localDateStr() } = {}) {
  const errors = [];
  const changed = (k) => !existing || (input[k] ?? "") !== (existing[k] ?? "");
  const { startDate, endDate, submissionDeadline } = input;

  // --- required text fields & sane lengths ---
  if (!norm(input.title)) errors.push("Hackathon name is required.");
  else if (norm(input.title).length > 100) errors.push("Hackathon name can't be longer than 100 characters.");
  if (!norm(input.location)) errors.push("Location is required.");
  else if (norm(input.location).length > 120) errors.push("Location can't be longer than 120 characters.");
  if (!norm(input.description)) errors.push("Description is required.");
  else if (String(input.description).length > 5000) errors.push("Description can't be longer than 5000 characters.");
  if (String(input.rewards || "").length > 1000) errors.push("Rewards can't be longer than 1000 characters.");
  if (changed("duration") && parseDurationHours(input.duration) == null) {
    errors.push('Duration not understood — use something like "48 Hours" or "2 days".');
  }

  // --- start / end ---
  const startOk = isValidDateStr(startDate);
  const endOk = isValidDateStr(endDate);
  if (!startOk) errors.push("Start date is required and must be a real date.");
  if (!endOk) errors.push("End date is required and must be a real date.");
  if (startOk && changed("startDate") && startDate < today) errors.push("Start date can't be in the past.");
  if (endOk && changed("endDate") && endDate < today) errors.push("End date can't be in the past.");
  if (startOk && endOk && endDate < startDate) errors.push("End date can't be before the start date.");
  const rangeOk = startOk && endOk && endDate >= startDate;

  // --- duration vs. the dates ---
  if (rangeOk && (changed("startDate") || changed("endDate") || changed("duration"))) {
    const hours = parseDurationHours(input.duration);
    if (hours != null) {
      const available = inclusiveDays(startDate, endDate) * 24;
      if (hours > available) {
        errors.push(`Duration (${input.duration}) is longer than the ${available} hours between the start and end dates.`);
      }
    }
  }

  // --- submission deadline ---
  if (submissionDeadline) {
    if (!isValidDateStr(submissionDeadline)) {
      errors.push("Submission deadline must be a real date.");
    } else if (rangeOk && (changed("submissionDeadline") || changed("startDate") || changed("endDate"))) {
      if (submissionDeadline < startDate) errors.push("Submission deadline can't be before the hackathon starts.");
      else if (submissionDeadline > endDate) errors.push("Submission deadline can't be after the hackathon ends.");
    }
  }

  // --- timeline milestones ---
  const rows = Array.isArray(input.timeline) ? input.timeline : [];
  const seenTimes = new Set();
  rows.forEach((row, i) => {
    const n = i + 1;
    const label = norm(row?.label);
    const date = row?.date || "";
    if (!label && !date) return; // blank row, ignored
    if (!label) return errors.push(`Milestone ${n}: add a name.`);
    if (!date) return errors.push(`Milestone "${row.label.trim()}": pick a date and time.`);
    if (!isValidDateTimeStr(date)) return errors.push(`Milestone "${row.label.trim()}": that isn't a valid date and time.`);
    if (rangeOk && (date.slice(0, 10) < startDate || date.slice(0, 10) > endDate)) {
      errors.push(`Milestone "${row.label.trim()}" (${date.replace("T", " ")}) falls outside the event (${startDate} → ${endDate}).`);
    }
    // The same milestone name may repeat (e.g. a ceremony on several days); only identical times clash.
    const key = date.slice(0, 16);
    if (seenTimes.has(key)) errors.push(`Two milestones are scheduled at the same time (${key.replace("T", " ")}).`);
    seenTimes.add(key);
  });

  // --- closing date (Member 3) ---
  // Required for every new hackathon; must fall on/after the end date and within
  // MAX_CLOSING_DAYS_AFTER_END days of it (time for judging to finish, not forever).
  const { closingDate } = input;
  if (!closingDate) {
    if (!existing || existing.closingDate) errors.push("Closing date is required — the day the admin will be asked to close the hackathon and issue certificates.");
  } else if (!isValidDateStr(closingDate)) {
    errors.push("Closing date must be a real date.");
  } else if (endOk && (changed("closingDate") || changed("endDate"))) {
    if (closingDate < endDate) errors.push("Closing date can't be before the end date.");
    else if (inclusiveDays(endDate, closingDate) - 1 > MAX_CLOSING_DAYS_AFTER_END) {
      errors.push(`Closing date must be within ${MAX_CLOSING_DAYS_AFTER_END} days of the end date.`);
    }
  }

  // --- categories (Member 1) ---
  if (Array.isArray(input.categories)) {
    const cats = [...new Set(input.categories.map(norm).filter(Boolean))];
    if (!cats.length && !norm(input.category)) errors.push("Pick at least one category.");
    if (cats.length > MAX_CATEGORIES) errors.push(`A hackathon can have at most ${MAX_CATEGORIES} categories.`);
  }

  // --- team size ---
  if (changed("teamSize") || changed("minTeamSize") || changed("maxTeamSize")) {
    const t = parseTeamSize(input.teamSize);
    if (!t) errors.push('Team size not understood — use a format like "2–5 members".');
    else if (t.min < 1) errors.push("Teams need at least 1 member.");
    else if (t.max < t.min) errors.push("Team size: the maximum can't be smaller than the minimum.");
    else if (t.max > 50) errors.push("Team size: the maximum can't exceed 50.");
  }

  // --- clashes with other hackathons ---
  // Any number of hackathons can run in parallel. Two ACTIVE hackathons clash only when their dates
  // overlap AND they share something: the same location (a venue can't be double-booked) or a
  // category (they'd compete for the same participants, judges and mentors). Archived (ended or
  // deleted) ones don't count. The same event also can't be created twice.
  if (rangeOk) {
    const title = norm(input.title);
    const loc = norm(input.location);
    const myCats = hackathonCategories(input).map((c) => c.toLowerCase());
    for (const o of others) {
      if (!o || o.archived) continue;
      if (!isValidDateStr(o.startDate) || !isValidDateStr(o.endDate)) continue;
      if (title && norm(o.title) === title && o.startDate === startDate) {
        errors.push(`"${o.title}" already exists with the same start date.`);
        continue;
      }
      if (!rangesOverlap(startDate, endDate, o.startDate, o.endDate)) continue;
      const sameLoc = loc && norm(o.location) === loc;
      const shared = hackathonCategories(o).filter((c) => myCats.includes(c.toLowerCase()));
      if (sameLoc && shared.length) {
        errors.push(`Clashes with "${o.title}" (${o.startDate} → ${o.endDate}) — same location (${o.location}) and same category (${shared.join(", ")}) on overlapping dates. Pick other dates.`);
      } else if (sameLoc) {
        errors.push(`Clashes with "${o.title}" (${o.startDate} → ${o.endDate}) — it already has ${o.location} booked on those dates. Pick other dates or another location.`);
      } else if (shared.length) {
        errors.push(`Clashes with "${o.title}" (${o.startDate} → ${o.endDate}) — it's also in ${shared.join(", ")} on those dates. Pick other dates or a different category.`);
      }
    }
  }
  return errors;
}

// ───────────────────────── Submission files ─────────────────────────
export const MAX_FILE_BYTES = 8 * 1024 * 1024; // 8 MB

// Everything a team may attach to a submission. `sig` is the kind of file content
// the server checks for, so renaming virus.exe to report.pdf doesn't get through.
export const ALLOWED_FILE_TYPES = {
  pdf:  { label: "PDF",                   sig: "pdf" },
  doc:  { label: "Word (legacy)",         sig: "ole" },
  docx: { label: "Word",                  sig: "zip" },
  ppt:  { label: "PowerPoint (legacy)",   sig: "ole" },
  pptx: { label: "PowerPoint",            sig: "zip" },
  zip:  { label: "ZIP archive",           sig: "zip" },
  png:  { label: "PNG image",             sig: "png" },
  jpg:  { label: "JPEG image",            sig: "jpg" },
  jpeg: { label: "JPEG image",            sig: "jpg" },
  txt:  { label: "Text",                  sig: "text" },
  md:   { label: "Markdown",              sig: "text" },
};
export const ALLOWED_EXTENSIONS = Object.keys(ALLOWED_FILE_TYPES);
export const ALLOWED_FILE_HINT =
  `${ALLOWED_EXTENSIONS.map((e) => "." + e).join(", ")} — up to ${MAX_FILE_BYTES / 1024 / 1024} MB`;
export const FILE_ACCEPT_ATTR = ALLOWED_EXTENSIONS.map((e) => "." + e).join(",");

export const fileExtension = (name) => {
  const m = String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : "";
};

// Cheap checks that only need the file's name and size (usable before reading it).
export function validateFileMeta(name, size) {
  const ext = fileExtension(name);
  if (!ext) return "The file needs an extension, e.g. report.pdf.";
  if (!ALLOWED_FILE_TYPES[ext]) return `".${ext}" files aren't accepted. Allowed: ${ALLOWED_FILE_HINT}.`;
  if (size != null && size > MAX_FILE_BYTES) return `File is too large (max ${MAX_FILE_BYTES / 1024 / 1024} MB).`;
  return null;
}

// ───────────────────────── Mentor files & videos (Member 2) ─────────────────────────
export const MENTOR_MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per file (each file is its own MongoDB document, max 16 MB)
export const MENTOR_MAX_FILES = 5;
export const MENTOR_FILE_TYPES = {
  ...ALLOWED_FILE_TYPES,
  mp4:  { label: "MP4 video",  sig: "ftyp" },
  mov:  { label: "QuickTime video", sig: "ftyp" },
  m4v:  { label: "M4V video",  sig: "ftyp" },
  webm: { label: "WebM video", sig: "webm" },
  xlsx: { label: "Excel",      sig: "zip" },
  csv:  { label: "CSV",        sig: "text" },
};
export const MENTOR_FILE_ACCEPT_ATTR = Object.keys(MENTOR_FILE_TYPES).map((e) => "." + e).join(",");
export const MENTOR_FILE_HINT = `documents, images, ZIP and videos (.mp4, .mov, .webm) — up to ${MENTOR_MAX_FILE_BYTES / 1024 / 1024} MB each, ${MENTOR_MAX_FILES} files per message`;
export function fileKind(name) {
  const ext = fileExtension(name);
  if (["mp4", "mov", "m4v", "webm"].includes(ext)) return "video";
  if (["png", "jpg", "jpeg"].includes(ext)) return "image";
  if (ext === "zip") return "archive";
  return MENTOR_FILE_TYPES[ext] ? "document" : "other";
}
export function validateMentorFileMeta(name, size) {
  const ext = fileExtension(name);
  if (!ext) return `"${name}" needs an extension, e.g. slides.pdf.`;
  if (!MENTOR_FILE_TYPES[ext]) return `".${ext}" files can't be shared. Allowed: ${MENTOR_FILE_HINT}.`;
  if (size != null && size > MENTOR_MAX_FILE_BYTES) return `"${name}" is too large (max ${MENTOR_MAX_FILE_BYTES / 1024 / 1024} MB).`;
  return null;
}
// Server-side check of one attachment's data URL. Returns { problem } or { bytes }.
export function validateMentorFile(name, data) {
  const meta = validateMentorFileMeta(name, null);
  if (meta) return { problem: meta };
  const m = String(data || "").match(/^data:[^;,]*(?:;[^;,]*)*;base64,([A-Za-z0-9+/=\s]*)$/);
  if (!m) return { problem: `"${name}" couldn't be read.` };
  const payload = m[1].replace(/\s/g, "");
  const bytes = Math.floor((payload.length * 3) / 4) - (payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0);
  if (bytes === 0) return { problem: `"${name}" is empty.` };
  if (bytes > MENTOR_MAX_FILE_BYTES) return { problem: `"${name}" is too large (max ${MENTOR_MAX_FILE_BYTES / 1024 / 1024} MB).` };
  const head = typeof Buffer !== "undefined"
    ? Buffer.from(payload.slice(0, 2048), "base64")
    : Uint8Array.from(atob(payload.slice(0, 2048)), (c) => c.charCodeAt(0));
  if (!signatureMatches(MENTOR_FILE_TYPES[fileExtension(name)].sig, head)) {
    return { problem: `The contents of "${name}" don't match its file type.` };
  }
  return { bytes };
}

// Does this leading chunk of bytes look like the claimed kind of file?
function signatureMatches(sig, b) {
  const starts = (...bytes) => bytes.every((v, i) => b[i] === v);
  switch (sig) {
    case "pdf": return starts(0x25, 0x50, 0x44, 0x46);                 // %PDF
    case "zip": return starts(0x50, 0x4b, 0x03, 0x04) || starts(0x50, 0x4b, 0x05, 0x06); // PK..
    case "ole": return starts(0xd0, 0xcf, 0x11, 0xe0);                 // legacy Office
    case "png": return starts(0x89, 0x50, 0x4e, 0x47);
    case "jpg": return starts(0xff, 0xd8, 0xff);
    case "text": return !Array.from(b.slice(0, 1024)).includes(0);     // no binary NULs
    case "ftyp": return b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70; // ....ftyp (MP4/MOV)
    case "webm": return starts(0x1a, 0x45, 0xdf, 0xa3);                // EBML (WebM/MKV)
    default: return false;
  }
}

// Full check of a "data:<mime>;base64,<payload>" upload (server side).
// Returns null if fine, else a message.
export function validateFileUpload(fileName, fileData) {
  if (!fileName && !fileData) return null; // the file is optional
  const metaProblem = validateFileMeta(fileName, null);
  if (metaProblem) return metaProblem;
  if (!fileData) return null; // legacy rows that only kept a name
  const m = String(fileData).match(/^data:[^;,]*(?:;[^;,]*)*;base64,([A-Za-z0-9+/=\s]*)$/);
  if (!m) return "The uploaded file couldn't be read.";
  const payload = m[1].replace(/\s/g, "");
  const bytes = Math.floor((payload.length * 3) / 4) - (payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0);
  if (bytes > MAX_FILE_BYTES) return `File is too large (max ${MAX_FILE_BYTES / 1024 / 1024} MB).`;
  if (bytes === 0) return "The uploaded file is empty.";
  const head = typeof Buffer !== "undefined"
    ? Buffer.from(payload.slice(0, 2048), "base64")
    : Uint8Array.from(atob(payload.slice(0, 2048)), (c) => c.charCodeAt(0));
  const ext = fileExtension(fileName);
  if (!signatureMatches(ALLOWED_FILE_TYPES[ext].sig, head)) {
    return `The contents don't look like a real .${ext} file. Make sure you uploaded the right file.`;
  }
  return null;
}
