// Integration tests for the HackHub API. They need a real MongoDB, so they only run when
// TEST_MONGO_URI is set (a throw-away database — it is wiped at the start):
//   TEST_MONGO_URI=mongodb://127.0.0.1:27017/hackhub_test npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";

const URI = process.env.TEST_MONGO_URI;
const SECRET = "test-secret";
const PORT = 5600 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const skip = !URI && "set TEST_MONGO_URI to run the API integration tests";

let server; let db; const tok = {}; const users = {};

async function call(method, path, token, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null; try { data = await r.json(); } catch {}
  return { status: r.status, data };
}
const iso = (d) => d.toLocaleDateString("en-CA");
const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const b64 = (bytes) => "data:application/octet-stream;base64," + Buffer.from(bytes).toString("base64");

before(async () => {
  if (skip) return;
  await mongoose.connect(URI);
  db = mongoose.connection.db;
  await db.dropDatabase();
  server = spawn("node", ["index.js"], { env: { ...process.env, PORT: String(PORT), MONGO_URI: URI, JWT_SECRET: SECRET, NODE_ENV: "test" }, stdio: "pipe" });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("server didn't start")), 15000);
    server.stdout.on("data", (d) => { if (String(d).includes("MongoDB connected")) { clearTimeout(t); resolve(); } });
    server.stderr.on("data", (d) => process.stderr.write(d));
  });
  await new Promise((r) => setTimeout(r, 800)); // let seeding/index builds finish
  const mk = async (key, role, extra = {}) => {
    const email = `${key}@t.com`;
    const r = await db.collection("users").insertOne({ name: key, email, password: "x", role, status: "Active", categories: [], skills: [], interests: [], ...extra });
    users[key] = { email, id: r.insertedId };
    tok[key] = jwt.sign({ id: String(r.insertedId), role, email }, SECRET);
  };
  await mk("admin", "admin");
  for (const k of ["ann", "bob", "cat", "dan", "eve"]) await mk(k, "participant");
  await mk("j1", "judge", { categories: ["Web"] }); await mk("j2", "judge", { categories: ["Web"] });
  await db.collection("categories").updateOne({ key: "web" }, { $setOnInsert: { name: "Web", key: "web", createdBy: "t" } }, { upsert: true });
});
after(async () => { if (skip) return; server?.kill(); await mongoose.disconnect(); });

const hack = (over = {}) => {
  const h = {
    title: "Test Hack", theme: "Web", category: "Web", startDate: plus(10), endDate: plus(12), location: "Venue A",
    duration: "48 Hours", teamSize: "2–3 members", description: "d", rewards: "r", submissionDeadline: plus(11), timeline: [], ...over,
  };
  if (!("closingDate" in over)) h.closingDate = h.endDate; // required since closing dates were added
  return h;
};
let H1;

test("hackathon: dates, times and clashes are validated by the server", { skip }, async () => {
  const bad = await call("POST", "/api/hackathons", tok.admin, hack({ startDate: plus(-3), endDate: plus(1) }));
  assert.equal(bad.status, 400); assert.match(bad.data.error, /can't be in the past/);
  const rev = await call("POST", "/api/hackathons", tok.admin, hack({ startDate: plus(12), endDate: plus(10) }));
  assert.match(rev.data.error, /before the start/);
  const tl = await call("POST", "/api/hackathons", tok.admin, hack({ timeline: [{ label: "Kickoff", date: "" }] }));
  assert.match(tl.data.error, /pick a date and time/);
  const ok = await call("POST", "/api/hackathons", tok.admin, hack());
  assert.equal(ok.status, 200); H1 = ok.data.id;
  assert.equal(ok.data.minTeamSize, 2); assert.equal(ok.data.maxTeamSize, 3);
  // Test Hack: Web, Venue A. Same location + overlapping dates -> clash (even another category)
  const clash = await call("POST", "/api/hackathons", tok.admin, hack({ title: "Other", category: "AI", theme: "AI", startDate: plus(12), endDate: plus(14), submissionDeadline: "" }));
  assert.equal(clash.status, 400); assert.match(clash.data.error, /Clashes with "Test Hack"/);
  // same category elsewhere on overlapping dates -> clash
  const sameCat = await call("POST", "/api/hackathons", tok.admin, hack({ title: "Other", location: "Venue B", startDate: plus(12), endDate: plus(14), submissionDeadline: "" }));
  assert.equal(sameCat.status, 400); assert.match(sameCat.data.error, /also in Web/);
  // different location AND different category -> runs in parallel
  const parallel = await call("POST", "/api/hackathons", tok.admin, hack({ title: "Other", category: "AI", theme: "AI", location: "Venue B", startDate: plus(12), endDate: plus(14), submissionDeadline: "" }));
  assert.equal(parallel.status, 200);
  // back-to-back at the same location is fine
  const nextDoor = await call("POST", "/api/hackathons", tok.admin, hack({ title: "Next Door", startDate: plus(13), endDate: plus(14), submissionDeadline: "" }));
  assert.equal(nextDoor.status, 200);
  // editing so that the dates run into a clashing event is refused
  const edit = await call("PUT", `/api/hackathons/${H1}`, tok.admin, { endDate: plus(9) });
  assert.equal(edit.status, 400);
  const edit2 = await call("PUT", `/api/hackathons/${H1}`, tok.admin, { endDate: plus(13), submissionDeadline: plus(11) });
  assert.match(edit2.data.error, /Clashes with "Next Door"/);
  // moving location isn't enough: Next Door is also Web
  const edit3 = await call("PUT", `/api/hackathons/${H1}`, tok.admin, { endDate: plus(13), submissionDeadline: plus(11), location: "Venue C" });
  assert.equal(edit3.status, 400); assert.match(edit3.data.error, /also in Web/);
});

test("joining: overlapping hackathons warn first, and the participant can confirm", { skip }, async () => {
  // (the API refuses overlapping hackathons, so plant one directly to test the participant rule)
  const mid = { data: { id: String((await db.collection("hackathons").insertOne({ title: "Overlapper", location: "Venue C", startDate: plus(11), endDate: plus(13), teamSize: "1", minTeamSize: 1, maxTeamSize: 1, category: "Web", archived: false })).insertedId) } };
  assert.equal((await call("POST", "/api/registrations", tok.eve, { hackathonId: H1 })).status, 200);
  const r = await call("POST", "/api/registrations", tok.eve, { hackathonId: mid.data.id });
  assert.equal(r.status, 409); assert.equal(r.data.code, "overlap"); assert.match(r.data.error, /Are you sure you want to join/);
  const ok = await call("POST", "/api/registrations", tok.eve, { hackathonId: mid.data.id, confirmOverlap: true });
  assert.equal(ok.status, 200);
  await call("DELETE", "/api/registrations", tok.eve, { hackathonId: mid.data.id }); // leave the planted event again
});

let T1;
test("teams: create, size limit, direct join, no double-teaming", { skip }, async () => {
  for (const k of ["ann", "bob", "cat", "dan"]) assert.equal((await call("POST", "/api/registrations", tok[k], { hackathonId: H1 })).status, 200);
  const noReg = await call("POST", "/api/teams", tok.admin, { hackathonId: H1, name: "x" });
  assert.equal(noReg.status, 403); // admins aren't participants
  const t = await call("POST", "/api/teams", tok.ann, { hackathonId: H1, name: "Alpha" });
  assert.equal(t.status, 200); T1 = t.data.id;
  assert.equal(t.data.leaderEmail, "ann@t.com");
  assert.match((await call("POST", "/api/teams", tok.bob, { hackathonId: H1, name: "alpha" })).data.error, /already exists/);
  assert.match((await call("POST", "/api/teams", tok.ann, { hackathonId: H1, name: "Beta" })).data.error, /already on a team/);
  assert.equal((await call("POST", `/api/teams/${T1}/join`, tok.bob)).status, 200);
  assert.match((await call("POST", `/api/teams/${T1}/join`, tok.bob)).data.error, /already on a team/);
  assert.equal((await call("POST", `/api/teams/${T1}/join`, tok.cat)).status, 200);          // 3/3
  const full = await call("POST", `/api/teams/${T1}/join`, tok.dan);
  assert.equal(full.status, 400); assert.match(full.data.error, /full/);
  const unreg = await call("POST", `/api/teams/${T1}/join`, tok.eve); // eve is registered for H1 too, but team is full
  assert.equal(unreg.status, 400);
});

test("teams: invites by email — only the leader, valid emails, accepting registers you", { skip }, async () => {
  // dan joins nothing yet; free a seat first
  assert.equal((await call("POST", `/api/teams/${T1}/leave`, tok.cat)).status, 200);
  assert.match((await call("POST", `/api/teams/${T1}/invite`, tok.bob, { email: "dan@t.com" })).data.error, /Only the team leader/);
  assert.match((await call("POST", `/api/teams/${T1}/invite`, tok.ann, { email: "nope" })).data.error, /valid email/);
  assert.match((await call("POST", `/api/teams/${T1}/invite`, tok.ann, { email: "ghost@t.com" })).data.error, /No participant account/);
  assert.match((await call("POST", `/api/teams/${T1}/invite`, tok.ann, { email: "bob@t.com" })).data.error, /already on your team/);
  // a participant who hasn't joined the hackathon yet
  await db.collection("users").insertOne({ name: "fay", email: "fay@t.com", password: "x", role: "participant", status: "Active" });
  const fay = jwt.sign({ id: String((await db.collection("users").findOne({ email: "fay@t.com" }))._id), role: "participant", email: "fay@t.com" }, SECRET);
  tok.fay = fay;
  const inv = await call("POST", `/api/teams/${T1}/invite`, tok.ann, { email: "fay@t.com" });
  assert.equal(inv.status, 200);
  assert.match((await call("POST", `/api/teams/${T1}/invite`, tok.ann, { email: "fay@t.com" })).data.error, /already invited/);
  assert.match((await call("POST", `/api/teams/${T1}/invite`, tok.ann, { email: "dan@t.com" })).data.error, /limit is 3/); // 2 members + 1 pending
  const mine = await call("GET", "/api/team-invites", fay);
  assert.equal(mine.data.length, 1);
  assert.match((await call("POST", `/api/team-invites/${inv.data.id}/accept`, tok.dan)).data.error, /not found/);
  const acc = await call("POST", `/api/team-invites/${inv.data.id}/accept`, fay);
  assert.equal(acc.status, 200); assert.equal(acc.data.registered, true);
  assert.equal(acc.data.team.members.length, 3);
  const regs = await call("GET", "/api/registrations");
  assert.ok(regs.data.some((r) => r.participantEmail === "fay@t.com" && r.hackathonId === H1));
});

test("teams: leader removes members, leadership passes on when the leader leaves", { skip }, async () => {
  assert.match((await call("DELETE", `/api/teams/${T1}/members/bob@t.com`, tok.bob)).data.error, /Only the team leader/);
  assert.equal((await call("DELETE", `/api/teams/${T1}/members/bob@t.com`, tok.ann)).status, 200);
  assert.equal((await call("POST", `/api/teams/${T1}/leave`, tok.ann)).status, 200);
  const teams = await call("GET", `/api/teams?hackathonId=${H1}`);
  assert.equal(teams.data[0].members.length, 1);
  assert.equal(teams.data[0].leaderEmail, "fay@t.com");
  // back to two members for the submission tests
  assert.equal((await call("POST", `/api/teams/${T1}/join`, tok.ann)).status, 200);
});

let S1;
test("submissions: need a valid team, deadline, and an allowed file type", { skip }, async () => {
  const body = { hackathonId: H1, projectTitle: "P", description: "D", category: "Web" };
  assert.match((await call("POST", "/api/submissions", tok.dan, body)).data.error, /Create or join a team/);
  assert.match((await call("POST", "/api/submissions", tok.ann, { ...body, fileName: "x.exe", fileData: b64([1, 2]) })).data.error, /aren't accepted/);
  assert.match((await call("POST", "/api/submissions", tok.ann, { ...body, fileName: "x.pdf", fileData: b64([0x4d, 0x5a]) })).data.error, /don't look like a real/);
  assert.match((await call("POST", "/api/submissions", tok.ann, { ...body, githubLink: "ftp://x" })).data.error, /http/);
  const ok = await call("POST", "/api/submissions", tok.ann, { ...body, fileName: "x.pdf", fileData: b64([0x25, 0x50, 0x44, 0x46, 0x2d]) });
  assert.equal(ok.status, 200); S1 = ok.data.id;
  assert.equal(ok.data.teamMembers, "fay, ann"); // leader first
  assert.match((await call("POST", "/api/submissions", tok.fay, body)).data.error, /already submitted/);
  const upd = await call("PUT", `/api/submissions/${S1}`, tok.fay, { projectTitle: "P2" }); // a teammate may edit
  assert.equal(upd.status, 200); assert.equal(upd.data.projectTitle, "P2");
  assert.equal((await call("PUT", `/api/submissions/${S1}`, tok.dan, { projectTitle: "no" })).status, 403);
  // submitted team can't drop below the minimum
  assert.match((await call("POST", `/api/teams/${T1}/leave`, tok.ann)).data.error, /needs at least 2/);
  assert.match((await call("DELETE", `/api/teams/${T1}`, tok.fay)).data.error, /can't be disbanded/);
});

test("submissions: deadline is enforced by the server", { skip }, async () => {
  const past = await db.collection("hackathons").insertOne({ title: "Closing", location: "Z", startDate: plus(-1), endDate: plus(3), submissionDeadline: plus(-1), teamSize: "1", minTeamSize: 1, maxTeamSize: 1, category: "Web", archived: false });
  await db.collection("registrations").insertOne({ hackathonId: String(past.insertedId), participantEmail: "dan@t.com" });
  const r = await call("POST", "/api/submissions", tok.dan, { hackathonId: String(past.insertedId), projectTitle: "P", description: "D" });
  assert.match(r.data.error, /deadline .* has passed/);
});

test("evaluations: assigned judges only, one per judge, scores bounded", { skip }, async () => {
  // Judges only get requests for hackathons in their own categories.
  await mk("jai", "judge", { categories: ["AI"] });
  const wrongCat = await call("POST", "/api/assignments", tok.admin, { hackathonId: H1, judgeEmail: users.jai.email });
  assert.equal(wrongCat.status, 400); assert.match(wrongCat.data.error, /only be assigned to hackathons in their own categories/);
  // Assigning sends a request; the judge must accept before scoring.
  const reqs = {};
  for (const j of ["j1", "j2"]) {
    const r = await call("POST", "/api/assignments", tok.admin, { hackathonId: H1, judgeEmail: users[j].email });
    assert.equal(r.status, 200); assert.equal(r.data.status, "pending"); reqs[j] = r.data.id;
  }
  const good = { submissionId: S1, feedback: "nice", scores: { innovation: 4, design: 3, functionality: 5 } };
  assert.match((await call("POST", "/api/evaluations", tok.j1, good)).data.error, /Accept the judging request/);
  // Declining needs a reason; another judge can't answer someone else's request.
  assert.match((await call("POST", `/api/assignments/${reqs.j1}/respond`, tok.j1, { decision: "decline", reason: "no" })).data.error, /explain why/);
  assert.equal((await call("POST", `/api/assignments/${reqs.j1}/respond`, tok.j2, { decision: "accept" })).status, 404);
  const declined = await call("POST", `/api/assignments/${reqs.j1}/respond`, tok.j1, { decision: "decline", reason: "Travelling on those dates." });
  assert.equal(declined.data.status, "declined");
  assert.ok(!(await call("GET", "/api/assignments")).data.find((a) => a.id === reqs.j1).declineReason); // reason hidden from the public
  assert.equal((await call("GET", "/api/assignments", tok.admin)).data.find((a) => a.id === reqs.j1).declineReason, "Travelling on those dates.");
  // Asking again re-opens the request; this time both accept.
  assert.equal((await call("POST", "/api/assignments", tok.admin, { hackathonId: H1, judgeEmail: users.j1.email })).data.status, "pending");
  for (const j of ["j1", "j2"]) assert.equal((await call("POST", `/api/assignments/${reqs[j]}/respond`, tok[j], { decision: "accept" })).data.status, "accepted");
  assert.equal((await call("POST", "/api/evaluations", tok.ann, good)).status, 403);                  // not a judge
  await db.collection("users").insertOne({ name: "j3", email: "j3@t.com", password: "x", role: "judge", status: "Active", categories: ["Web"] });
  const j3 = jwt.sign({ id: String((await db.collection("users").findOne({ email: "j3@t.com" }))._id), role: "judge", email: "j3@t.com" }, SECRET);
  assert.match((await call("POST", "/api/evaluations", j3, good)).data.error, /not assigned/);
  // Judging can't open before the hackathon starts; once it has, scoring works.
  const early = await call("POST", "/api/evaluations", tok.j1, good);
  assert.equal(early.status, 409);
  assert.match(early.data.error, /hasn't started/);
  await db.collection("hackathons").updateOne({ _id: new mongoose.Types.ObjectId(H1) }, { $set: { startDate: plus(-1) } });
  assert.match((await call("POST", "/api/evaluations", tok.j1, { ...good, scores: { innovation: 9, design: 3, functionality: 5 } })).data.error, /between 0 and 5/);
  assert.match((await call("POST", "/api/evaluations", tok.j1, { ...good, scores: { innovation: 4 } })).data.error, /Enter a score/);
  assert.equal((await call("POST", "/api/evaluations", tok.j1, good)).status, 200);
  assert.match((await call("POST", "/api/evaluations", tok.j1, good)).data.error, /already evaluated/);
  assert.equal((await call("POST", "/api/evaluations", tok.j2, { ...good, scores: { innovation: 2, design: 2, functionality: 2 } })).status, 200);
  const all = await call("GET", "/api/evaluations");
  assert.equal(all.data.filter((e) => e.submissionId === S1).length, 2);
});

test("after judging, an admin can't remove the judge, the judge assignment, or the project", { skip }, async () => {
  const rm = await call("DELETE", "/api/assignments", tok.admin, { hackathonId: H1, judgeEmail: users.j1.email });
  assert.equal(rm.status, 409); assert.match(rm.data.error, /already evaluated 1 project/);
  const clear = await call("POST", "/api/assignments", tok.admin, { hackathonId: H1, judgeEmail: "" });
  assert.equal(clear.status, 409);
  const del = await call("DELETE", `/api/users/${users.j1.email}`, tok.admin);
  assert.equal(del.status, 409); assert.match(del.data.error, /can't be deleted/);
  const sub = await call("DELETE", `/api/submissions/${S1}`, tok.admin);
  assert.equal(sub.status, 409); assert.match(sub.data.error, /evaluated by 2 judges/);
  assert.equal((await call("DELETE", `/api/submissions/${S1}`, tok.fay)).status, 409);
  // …but a judge who hasn't scored anything can still be removed
  assert.equal((await call("DELETE", "/api/assignments", tok.admin, { hackathonId: H1, judgeEmail: "j3@t.com" })).status, 200);
  // and a scored project can't be edited or have its team changed
  assert.match((await call("PUT", `/api/submissions/${S1}`, tok.ann, { projectTitle: "late" })).data.error, /already scored/);
  assert.match((await call("POST", `/api/teams/${T1}/leave`, tok.fay)).data.error, /locked/);
  assert.match((await call("DELETE", "/api/registrations", tok.ann, { hackathonId: H1 })).data.error, /locked/);
});

test("event management: required fields, and a restored hackathon can't recreate a clash", { skip }, async () => {
  const noLoc = await call("POST", "/api/hackathons", tok.admin, hack({ title: "No Loc", location: "", startDate: plus(60), endDate: plus(61), submissionDeadline: "" }));
  assert.equal(noLoc.status, 400); assert.match(noLoc.data.error, /Location is required/);
  const noDesc = await call("POST", "/api/hackathons", tok.admin, hack({ title: "No Desc", description: " ", startDate: plus(60), endDate: plus(61), submissionDeadline: "" }));
  assert.match(noDesc.data.error, /Description is required/);
  // archive a hackathon, schedule another over the same days, then try to restore the first
  const a = await call("POST", "/api/hackathons", tok.admin, hack({ title: "Archivable", startDate: plus(70), endDate: plus(72), submissionDeadline: "" }));
  assert.equal(a.status, 200);
  assert.equal((await call("PUT", `/api/hackathons/${a.data.id}`, tok.admin, { archived: true })).status, 200);
  const b = await call("POST", "/api/hackathons", tok.admin, hack({ title: "Takes Its Slot", startDate: plus(71), endDate: plus(73), submissionDeadline: "" }));
  assert.equal(b.status, 200);
  const restore = await call("PUT", `/api/hackathons/${a.data.id}`, tok.admin, { archived: false });
  assert.equal(restore.status, 400); assert.match(restore.data.error, /Can't restore.*Clashes with "Takes Its Slot"/);
});

test("deleted judges: scored work is protected, evaluations keep the judge's name, unscored judges leave no dangling assignment", { skip }, async () => {
  const e = (await call("GET", "/api/evaluations")).data.find((x) => x.submissionId === S1 && x.judgeEmail === "j1@t.com");
  assert.equal(e.judgeName, "j1"); // snapshot stored with the evaluation
  // j3 never scored: assign, delete the account, and the assignment disappears with it
  await call("POST", "/api/assignments", tok.admin, { hackathonId: H1, judgeEmail: "j3@t.com" });
  assert.equal((await call("DELETE", "/api/users/j3@t.com", tok.admin)).status, 200);
  const left = await call("GET", "/api/assignments");
  assert.ok(!left.data.some((a) => a.judgeEmail === "j3@t.com"));
  // the scored judges, their evaluations and the project are all still there
  assert.equal((await call("GET", "/api/evaluations")).data.filter((x) => x.submissionId === S1).length, 2);
  assert.ok((await call("GET", "/api/submissions")).data.some((x) => x.id === S1));
});

test("signup rejects a malformed email", { skip }, async () => {
  const r = await call("POST", "/api/register", null, { name: "X", email: "not-an-email", password: "Passw0rd!" });
  assert.equal(r.status, 400); assert.match(r.data.error, /valid email/);
});
