import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isValidDateStr, isValidDateTimeStr, rangesOverlap, parseTeamSize, teamLimitsFor, teamSizeProblem,
  validateHackathon, hackathonStatus, readyToClose, specializationMatches, validateMentorFile, hackathonCategories, suggestFreeSlot, addDays, validateFileUpload, validateFileMeta, deadlinePassed, parseDurationHours,
} from "../validation.js";

const TODAY = "2026-11-14";
const base = {
  title: "New Hack", category: "Web", startDate: "2026-12-01", endDate: "2026-12-03", location: "Muscat Hub",
  duration: "48 Hours", teamSize: "2–5 members", submissionDeadline: "2026-12-02", timeline: [], description: "A hackathon.",
  closingDate: "2026-12-10",
};
const v = (over = {}, opts = {}) => validateHackathon({ ...base, ...over }, { today: TODAY, ...opts });
const has = (errs, re) => errs.some((e) => re.test(e));

test("date helpers", () => {
  assert.ok(isValidDateStr("2026-02-28"));
  assert.ok(!isValidDateStr("2026-02-31"));
  assert.ok(!isValidDateStr("26-1-1"));
  assert.ok(isValidDateTimeStr("2026-12-01T09:30"));
  assert.ok(!isValidDateTimeStr("2026-12-01T25:00"));
  assert.ok(rangesOverlap("2026-12-01", "2026-12-03", "2026-12-03", "2026-12-05"));
  assert.ok(!rangesOverlap("2026-12-01", "2026-12-02", "2026-12-03", "2026-12-05"));
  assert.equal(parseDurationHours("2 days"), 48);
});

test("deadline runs through the end of the day", () => {
  assert.equal(deadlinePassed("2026-12-02", new Date(2026, 11, 2, 23, 0)), false);
  assert.equal(deadlinePassed("2026-12-02", new Date(2026, 11, 3, 0, 1)), true);
});

test("a valid hackathon passes", () => assert.deepEqual(v(), []));

test("dates: past, reversed, impossible", () => {
  assert.ok(has(v({ startDate: "2026-11-01", endDate: "2026-12-03" }), /Start date can't be in the past/));
  assert.ok(has(v({ startDate: "2026-12-05", endDate: "2026-12-03" }), /before the start/));
  assert.ok(has(v({ startDate: "2026-02-31" }), /real date/));
  assert.ok(has(v({ startDate: "", endDate: "" }), /Start date is required/));
});

test("editing doesn't re-judge untouched legacy dates", () => {
  const existing = { ...base, startDate: "2026-11-10", endDate: "2026-11-20", submissionDeadline: "" };
  assert.deepEqual(v({ ...existing, title: "Renamed" }, { existing }), []);
});

test("required fields, lengths and duration format", () => {
  assert.ok(has(v({ title: "  " }), /name is required/));
  assert.ok(has(v({ title: "x".repeat(101) }), /100 characters/));
  assert.ok(has(v({ location: "" }), /Location is required/));
  assert.ok(has(v({ description: "" }), /Description is required/));
  assert.ok(has(v({ description: "x".repeat(5001) }), /5000/));
  assert.ok(has(v({ duration: "a while" }), /Duration not understood/));
  assert.deepEqual(v({ duration: "2 days", startDate: "2026-12-01", endDate: "2026-12-02" }), []);
});

test("duration must fit between the dates", () => {
  assert.ok(has(v({ startDate: "2026-12-01", endDate: "2026-12-01", submissionDeadline: "" }), /longer than the 24 hours/));
});

test("submission deadline must sit inside the event", () => {
  assert.ok(has(v({ submissionDeadline: "2026-11-30" }), /before the hackathon starts/));
  assert.ok(has(v({ submissionDeadline: "2026-12-04" }), /after the hackathon ends/));
});

test("timeline: complete, inside the event, no clashes", () => {
  assert.ok(has(v({ timeline: [{ label: "Kickoff", date: "" }] }), /pick a date and time/));
  assert.ok(has(v({ timeline: [{ label: "", date: "2026-12-01T09:00" }] }), /add a name/));
  assert.ok(has(v({ timeline: [{ label: "Late", date: "2026-12-09T09:00" }] }), /outside the event/));
  assert.ok(has(v({ timeline: [{ label: "A", date: "2026-12-01T09:00" }, { label: "B", date: "2026-12-01T09:00" }] }), /same time/));
  assert.ok(!has(v({ timeline: [{ label: "A", date: "2026-12-01T09:00" }, { label: "a", date: "2026-12-01T10:00" }] }), /twice/)); // repeating a name is fine
  assert.deepEqual(v({ timeline: [{ label: "A", date: "2026-12-01T09:00" }, { label: "", date: "" }] }), []);
});

test("clashes: overlapping dates + same location or shared category; otherwise parallel is fine", () => {
  // base: Web, Muscat Hub, 2026-12-01 → 2026-12-03
  const other = { id: "x", title: "Other", location: " muscat HUB ", category: "AI", startDate: "2026-12-03", endDate: "2026-12-05" };
  // same venue (case/space-insensitive), overlapping day -> clash even in another category
  assert.ok(has(v({}, { others: [other] }), /already has .* booked/));
  // same category elsewhere on overlapping days -> clash
  assert.ok(has(v({}, { others: [{ ...other, location: "Salalah", category: "Web" }] }), /also in Web/));
  // shared category via the extra-categories list
  assert.ok(has(v({ categories: ["Web", "Mobile"] }, { others: [{ ...other, location: "Salalah", category: "AI", categories: ["AI", "mobile"] }] }), /also in mobile/));
  // both shared -> one clash message naming both
  assert.ok(has(v({}, { others: [{ ...other, category: "Web" }] }), /same location .* and same category/));
  // different venue AND different category -> may run at the same time
  assert.deepEqual(v({}, { others: [{ ...other, location: "Salalah" }] }), []);
  // fine when the dates don't overlap
  assert.deepEqual(v({}, { others: [{ ...other, startDate: "2026-12-04", endDate: "2026-12-06" }] }), []);
  assert.deepEqual(v({}, { others: [{ ...other, startDate: "2026-11-27", endDate: "2026-11-30" }] }), []);
  // ending on the day the other one starts is the same day -> clash
  assert.ok(has(v({ endDate: "2026-12-03", submissionDeadline: "" }, { others: [other] }), /Clashes/));
  assert.deepEqual(v({}, { others: [{ ...other, archived: true }] }), []);
  // the exact same event twice, even at another venue
  assert.ok(has(v({}, { others: [{ ...other, title: "NEW hack", location: "Sohar", startDate: "2026-12-01", endDate: "2026-12-01" }] }), /already exists/));
});

test("team size parsing and limits", () => {
  assert.deepEqual(parseTeamSize("2–5 members"), { min: 2, max: 5 });
  assert.deepEqual(parseTeamSize("3 to 4"), { min: 3, max: 4 });
  assert.deepEqual(parseTeamSize("up to 4"), { min: 1, max: 4 });
  assert.deepEqual(parseTeamSize("4"), { min: 1, max: 4 });
  assert.deepEqual(parseTeamSize("5 members"), { min: 1, max: 5 });
  assert.deepEqual(teamLimitsFor({ teamSize: "5 members", minTeamSize: 5, maxTeamSize: 5 }), { min: 1, max: 5 });
  assert.equal(parseTeamSize("lots"), null);
  assert.ok(has(v({ teamSize: "lots" }), /Team size not understood/));
  assert.ok(has(v({ teamSize: "5-2" }), /maximum can't be smaller/));
  assert.deepEqual(teamLimitsFor({ teamSize: "3–5 members" }), { min: 3, max: 5 });
  assert.deepEqual(teamLimitsFor({ teamSize: "???" }), { min: 1, max: 10 });
  assert.match(teamSizeProblem(1, { min: 2, max: 5 }), /add 1 more member\./);
  assert.match(teamSizeProblem(6, { min: 2, max: 5 }), /at most 5/);
  assert.equal(teamSizeProblem(3, { min: 2, max: 5 }), null);
});

const b64 = (bytes) => "data:application/octet-stream;base64," + Buffer.from(bytes).toString("base64");
test("file types are limited and contents are checked", () => {
  assert.equal(validateFileUpload("", ""), null);
  assert.match(validateFileUpload("virus.exe", b64([1, 2, 3])), /aren't accepted/);
  assert.match(validateFileUpload("noext", b64([1])), /extension/);
  assert.equal(validateFileUpload("a.pdf", b64([0x25, 0x50, 0x44, 0x46, 0x2d])), null);
  assert.match(validateFileUpload("fake.pdf", b64([0x4d, 0x5a, 0x90, 0x00])), /don't look like a real \.pdf/);
  assert.equal(validateFileUpload("a.docx", b64([0x50, 0x4b, 0x03, 0x04])), null);
  assert.equal(validateFileUpload("a.png", b64([0x89, 0x50, 0x4e, 0x47])), null);
  assert.equal(validateFileUpload("notes.txt", b64(Buffer.from("hello"))), null);
  assert.match(validateFileUpload("notes.txt", b64([0x68, 0x00, 0x69])), /real \.txt/);
  assert.match(validateFileUpload("a.pdf", "garbage"), /couldn't be read/);
  assert.match(validateFileMeta("big.zip", 9 * 1024 * 1024), /too large/);
});

test("suggests the earliest free dates of the same length", () => {
  const busy = [
    { startDate: "2026-12-01", endDate: "2026-12-10" },
    { startDate: "2026-12-11", endDate: "2027-01-02" },
    { startDate: "2026-12-05", endDate: "2026-12-06", archived: true }, // ignored
  ];
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.deepEqual(suggestFreeSlot("2026-12-03", "2026-12-05", busy, "2026-11-17"), { startDate: "2027-01-03", endDate: "2027-01-05" });
  assert.deepEqual(suggestFreeSlot("2026-11-20", "2026-11-22", busy, "2026-11-17"), { startDate: "2026-11-20", endDate: "2026-11-22" }); // already free
  assert.deepEqual(suggestFreeSlot("2026-11-01", "2026-11-02", [], "2026-11-17"), { startDate: "2026-11-17", endDate: "2026-11-18" }); // never in the past
  assert.equal(suggestFreeSlot("bad", "2026-11-02", busy), null);
});

test("the same milestone name can repeat at different times, but not at the same time", () => {
  const rows = [{ label: "Ceremony", date: "2099-03-01T09:00" }, { label: "Ceremony", date: "2099-03-02T09:00" }];
  const base = { title: "Repeat Hack", startDate: "2099-03-01", endDate: "2099-03-03", location: "Muscat", duration: "48 Hours", teamSize: "2–5", submissionDeadline: "2099-03-03" };
  assert.ok(!has(v({ ...base, timeline: rows }), /listed twice/));
  assert.ok(has(v({ ...base, timeline: [rows[0], { label: "Ceremony", date: rows[0].date }] }), /same time/));
});

test("closing date is required on create, after the end date, within 30 days", () => {
  assert.ok(has(v({ closingDate: "" }), /Closing date is required/));
  assert.ok(has(v({ closingDate: "2026-12-02" }), /can't be before the end date/));
  assert.ok(has(v({ closingDate: "2027-02-01" }), /within 30 days/));
  assert.deepEqual(v({ closingDate: "2026-12-03" }), []);
  // Older hackathons without a closing date can still be edited.
  const legacy = { ...base, closingDate: "" };
  assert.ok(!has(validateHackathon({ ...legacy, title: "Renamed" }, { existing: legacy, today: TODAY }), /Closing date/));
});

test("categories: at most 3", () => {
  assert.ok(has(v({ categories: ["Web", "AI", "Mobile", "Data"] }), /at most 3 categories/));
  assert.deepEqual(v({ categories: ["Web", "AI"] }), []);
  assert.deepEqual(hackathonCategories({ category: "Web", categories: ["web", "AI"] }), ["Web", "AI"]);
});

test("hackathon status and closing", () => {
  const h = { startDate: "2026-12-01", endDate: "2026-12-03", closingDate: "2026-12-06" };
  assert.equal(hackathonStatus(h, "2026-11-30"), "Upcoming");
  assert.equal(hackathonStatus(h, "2026-12-02"), "Ongoing");
  assert.equal(hackathonStatus(h, "2026-12-04"), "Ended");
  assert.ok(!readyToClose(h, "2026-12-05"));
  assert.ok(readyToClose(h, "2026-12-06"));
  assert.ok(!readyToClose({ ...h, closed: true }, "2026-12-07"));
  assert.ok(!readyToClose({ ...h, archivedReason: "deleted" }, "2026-12-07"));
  assert.ok(readyToClose({ startDate: "2026-01-01", endDate: "2026-01-02" }, "2026-01-03")); // legacy: end date
});

test("judge specialization matching", () => {
  const h = { category: "AI", categories: ["AI", "Web"], theme: "Healthcare Innovation", title: "HealthTech Hackathon" };
  assert.deepEqual(specializationMatches(["AI", "Cybersecurity", "healthcare"], h), ["AI", "healthcare"]);
  assert.deepEqual(specializationMatches([], h), []);
});

test("mentor files: videos allowed, contents checked", () => {
  const mp4 = "data:video/mp4;base64," + Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 1, 2, 3, 4]).toString("base64");
  assert.ok(validateMentorFile("intro.mp4", mp4).bytes > 0);
  assert.match(validateMentorFile("intro.webm", mp4).problem, /don't match/);
  assert.match(validateMentorFile("tool.exe", mp4).problem, /can't be shared/);
});
