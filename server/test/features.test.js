// Integration tests for: independent multi-device sessions, participant ⇄ mentor file sharing,
// and automatic certificates (role-based IDs, digital seal, verification).
// Needs a throw-away MongoDB (it is wiped):  TEST_MONGO_URI=mongodb://127.0.0.1:27017/hackhub_test2 npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";

const URI = process.env.TEST_MONGO_URI ? process.env.TEST_MONGO_URI.replace(/\/[^/?]*(\?|$)/, "/hackhub_features_test$1") : "";
const SECRET = "test-secret";
const PORT = 5900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const skip = !URI && "set TEST_MONGO_URI to run the API integration tests";

let server; let db; const tok = {}; const ids = {};
async function call(method, path, token, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null; const raw = Buffer.from(await r.arrayBuffer());
  try { data = JSON.parse(raw.toString()); } catch { data = raw; }
  return { status: r.status, data, headers: r.headers };
}
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); };
const pdfData = "data:application/pdf;base64," + Buffer.from("%PDF-1.4\n% test file\n%%EOF").toString("base64");
const exeData = "data:application/octet-stream;base64," + Buffer.from("MZ fake exe").toString("base64");

before(async () => {
  if (skip) return;
  await mongoose.connect(URI);
  db = mongoose.connection.db;
  await db.dropDatabase();
  server = spawn("node", ["index.js"], { env: { ...process.env, PORT: String(PORT), MONGO_URI: URI, JWT_SECRET: SECRET, NODE_ENV: "test", AUTO_CLOSE_GRACE_DAYS: "3" }, stdio: "pipe" });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("server didn't start")), 15000);
    server.stdout.on("data", (d) => { if (String(d).includes("MongoDB connected")) { clearTimeout(t); resolve(); } });
    server.stderr.on("data", (d) => process.stderr.write(d));
  });
  await new Promise((r) => setTimeout(r, 800));
  const mk = async (key, role) => {
    const email = `${key}@t.com`;
    const r = await db.collection("users").insertOne({ name: key.toUpperCase(), email, password: "x", role, status: "Active", categories: ["Web"], skills: [], interests: [] });
    ids[key] = String(r.insertedId);
    tok[key] = jwt.sign({ id: ids[key], role, email }, SECRET);
  };
  await mk("admin", "admin"); await mk("org", "organizer"); await mk("mentor", "mentor"); await mk("mentor2", "mentor");
  await mk("judge", "judge"); await mk("ann", "participant"); await mk("bob", "participant"); await mk("cat", "participant");
});
after(async () => { if (skip) return; server?.kill(); await mongoose.disconnect(); });

test("sessions: many users/devices can be signed in at once, each token acts independently", { skip }, async () => {
  const [a, m, p] = await Promise.all([
    call("GET", "/api/certificates", tok.admin), call("GET", "/api/certificates", tok.mentor), call("GET", "/api/certificates", tok.ann),
  ]);
  assert.equal(a.status, 200); assert.equal(m.status, 200); assert.equal(p.status, 200);
  // A second token for the same user (another device) works alongside the first.
  const ann2 = jwt.sign({ id: ids.ann, role: "participant", email: "ann@t.com" }, SECRET, { expiresIn: "7d" });
  assert.equal((await call("GET", "/api/certificates", ann2)).status, 200);
  assert.equal((await call("GET", "/api/certificates", tok.ann)).status, 200);
});

let H;
test("file sharing: participant → mentor and mentor → participant/team, only allowed types, private", { skip }, async () => {
  H = String((await db.collection("hackathons").insertOne({
    title: "Share Hack", category: "Web", categories: ["Web"], startDate: day(-1), endDate: day(3), closingDate: day(3),
    location: "Lab", teamSize: "1-3", minTeamSize: 1, maxTeamSize: 3, organizerEmail: "org@t.com", archived: false,
  })).insertedId);
  await db.collection("mentorassignments").insertOne({ hackathonId: H, mentorEmail: "mentor@t.com" });
  for (const k of ["ann", "bob"]) await db.collection("registrations").insertOne({ hackathonId: H, participantEmail: `${k}@t.com` });
  const team = await db.collection("teams").insertOne({ hackathonId: H, name: "Rockets", nameKey: "rockets", leaderEmail: "ann@t.com", members: ["ann@t.com", "bob@t.com"], isOpen: true });

  // participant → mentor
  const up = await call("POST", "/api/file-shares", tok.ann, { hackathonId: H, name: "draft.pdf", data: pdfData, note: "please review" });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  assert.deepEqual(up.data.recipientEmails, ["mentor@t.com"]);
  // blocked file type / fake contents
  assert.equal((await call("POST", "/api/file-shares", tok.ann, { hackathonId: H, name: "virus.exe", data: exeData })).status, 400);
  assert.equal((await call("POST", "/api/file-shares", tok.ann, { hackathonId: H, name: "fake.pdf", data: exeData })).status, 400);
  // not registered / not the mentor
  assert.equal((await call("POST", "/api/file-shares", tok.cat, { hackathonId: H, name: "a.pdf", data: pdfData })).status, 403);
  assert.equal((await call("POST", "/api/file-shares", tok.mentor2, { hackathonId: H, name: "a.pdf", data: pdfData, to: ["ann@t.com"] })).status, 403);
  // mentor sees and downloads it
  const ml = await call("GET", `/api/file-shares?hackathonId=${H}`, tok.mentor);
  assert.equal(ml.data.length, 1);
  const dl = await call("GET", `/api/file-shares/${up.data.id}/download`, tok.mentor);
  assert.equal(dl.status, 200); assert.match(String(dl.data), /%PDF/);
  // bob (teammate, not a recipient) can't download ann's private file
  assert.equal((await call("GET", `/api/file-shares/${up.data.id}/download`, tok.bob)).status, 403);
  // mentor → one participant (must be registered) and → whole team
  assert.equal((await call("POST", "/api/file-shares", tok.mentor, { hackathonId: H, name: "x.pdf", data: pdfData, to: ["cat@t.com"] })).status, 403);
  const one = await call("POST", "/api/file-shares", tok.mentor, { hackathonId: H, name: "feedback.pdf", data: pdfData, to: ["ann@t.com"] });
  assert.equal(one.status, 200);
  const all = await call("POST", "/api/file-shares", tok.mentor, { hackathonId: H, name: "guide.pdf", data: pdfData, teamId: String(team.insertedId) });
  assert.equal(all.status, 200); assert.deepEqual(all.data.recipientEmails.sort(), ["ann@t.com", "bob@t.com"]);
  const bobList = await call("GET", `/api/file-shares?hackathonId=${H}`, tok.bob);
  assert.deepEqual(bobList.data.map((s) => s.name), ["guide.pdf"]);
  assert.equal((await call("GET", `/api/file-shares/${all.data.id}/download`, tok.bob)).status, 200);
  // contacts
  const c = await call("GET", `/api/file-shares/contacts?hackathonId=${H}`, tok.mentor);
  assert.equal(c.data.mode, "mentor"); assert.equal(c.data.participants.length, 2); assert.equal(c.data.teams[0].name, "Rockets");
  // admin moderates; only the sender may delete
  assert.equal((await call("GET", `/api/file-shares?hackathonId=${H}`, tok.admin)).data.length, 3);
  assert.equal((await call("DELETE", `/api/file-shares/${one.data.id}`, tok.ann)).status, 403);
  assert.equal((await call("DELETE", `/api/file-shares/${one.data.id}`, tok.mentor)).status, 200);
});

test("certificates: issued automatically when a hackathon is complete, role-based IDs, verification", { skip }, async () => {
  const hid = String((await db.collection("hackathons").insertOne({
    title: "Done Hack", category: "Web", categories: ["Web"], startDate: day(-6), endDate: day(-2), closingDate: day(-1),
    location: "Hall", teamSize: "1-3", minTeamSize: 1, maxTeamSize: 3, organizerEmail: "org@t.com", archived: false,
  })).insertedId);
  await db.collection("mentorassignments").insertOne({ hackathonId: hid, mentorEmail: "mentor@t.com" });
  await db.collection("assignments").insertOne({ hackathonId: hid, judgeEmail: "judge@t.com" });
  await db.collection("registrations").insertOne({ hackathonId: hid, participantEmail: "cat@t.com" });
  const sub = await db.collection("submissions").insertOne({ hackathonId: hid, participantEmail: "cat@t.com", projectTitle: "Bot", status: "Evaluated" });
  await db.collection("evaluations").insertOne({ submissionId: String(sub.insertedId), judgeEmail: "judge@t.com", scores: { a: 8 } });

  await call("GET", "/api/bootstrap"); // runs the hourly jobs now
  await new Promise((r) => setTimeout(r, 500));
  const h = await db.collection("hackathons").findOne({ _id: new mongoose.Types.ObjectId(hid) });
  assert.equal(h.closed, true); assert.equal(h.closedBy, "system");

  const certs = await call("GET", `/api/certificates?all=1&hackathonId=${hid}`, tok.admin);
  const byRole = Object.fromEntries(certs.data.map((c) => [c.role, c]));
  assert.ok(byRole.participant && byRole.judge && byRole.mentor && byRole.organizer && byRole.admin, JSON.stringify(Object.keys(byRole)));
  assert.match(byRole.participant.code, /^HH-WIN-\d{4}-[0-9A-F]{4}-[0-9A-F]{4}$/); // 1st place
  assert.match(byRole.judge.code, /^HH-JDG-/); assert.match(byRole.mentor.code, /^HH-MEN-/);
  assert.match(byRole.organizer.code, /^HH-ORG-/); assert.match(byRole.admin.code, /^HH-ADM-/);
  assert.equal(new Set(certs.data.map((c) => c.code)).size, certs.data.length);

  // verification shows name, role, hackathon, validity
  const v = await call("GET", `/api/certificates/verify/${byRole.mentor.code.toLowerCase()}`);
  assert.equal(v.status, 200);
  assert.equal(v.data.valid, true); assert.equal(v.data.validity, "Valid"); assert.equal(v.data.digitallySigned, true);
  assert.equal(v.data.recipientName, "MENTOR"); assert.equal(v.data.role, "mentor"); assert.equal(v.data.hackathonTitle, "Done Hack");
  assert.equal((await call("GET", "/api/certificates/verify/HH-PAR-2026-0000-0000")).status, 404);
  assert.equal((await call("GET", "/api/certificates/verify/nonsense")).status, 400);
  // tampering breaks the digital seal
  await db.collection("certificates").updateOne({ code: byRole.judge.code }, { $set: { recipientName: "Someone Else" } });
  const t = await call("GET", `/api/certificates/verify/${byRole.judge.code}`);
  assert.equal(t.data.valid, false); assert.match(t.data.validity, /altered/);
  // revoking
  await call("PATCH", `/api/certificates/${byRole.organizer.id}/revoke`, tok.admin, { revoked: true });
  assert.equal((await call("GET", `/api/certificates/verify/${byRole.organizer.code}`)).data.validity, "Revoked");
  // PDF has the signature block
  const pdf = await call("GET", `/api/certificates/${byRole.participant.id}/pdf`, tok.cat);
  assert.equal(pdf.status, 200); assert.match(String(pdf.data), /Hackathon Director/); assert.match(String(pdf.data), /Digital seal/);
});

test("certificates: not auto-issued while projects are still being judged (grace period)", { skip }, async () => {
  const hid = String((await db.collection("hackathons").insertOne({
    title: "Judging Hack", category: "Web", startDate: day(-5), endDate: day(-2), closingDate: day(-1),
    location: "Room", teamSize: "1", minTeamSize: 1, maxTeamSize: 1, organizerEmail: "org@t.com", archived: false,
  })).insertedId);
  await db.collection("submissions").insertOne({ hackathonId: hid, participantEmail: "bob@t.com", projectTitle: "X", status: "Pending" });
  await call("GET", "/api/bootstrap");
  const h = await db.collection("hackathons").findOne({ _id: new mongoose.Types.ObjectId(hid) });
  assert.notEqual(h.closed, true);
});
