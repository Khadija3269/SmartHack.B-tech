import { beforeEach, describe, expect, it, vi } from "vitest";

// The store talks to the API through ./api; replace it so tests stay offline.
vi.mock("./api", () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

import { api } from "./api";
import {
  addCategory,
  adHasLink,
  cache,
  deleteHackathon,
  getCategories,
  isAdLive,
  joinedCount,
  myCategories,
  promotableHackathons,
  publishAnnouncement,
  removeCategory,
  renameCategory,
  usersSummary,
} from "./store";

const DAY = 24 * 60 * 60 * 1000;
const future = "2099-12-31";
const past = "2000-01-01";

function login(user) {
  sessionStorage.setItem("smarthack_session", JSON.stringify(user));
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  Object.assign(cache, {
    categories: [], users: [], hackathons: [], registrations: [], submissions: [],
    evaluations: [], assignments: [], mentorAssignments: [], questions: [], announcements: [],
  });
});

describe("categories are dynamic", () => {
  it("lists whatever the server returned, and admins get all of them", () => {
    cache.categories = [{ id: "1", name: "Web" }, { id: "2", name: "Quantum" }];
    expect(getCategories()).toEqual(["Web", "Quantum"]);
    login({ email: "a@t.com", role: "admin" });
    expect(myCategories()).toEqual(["Web", "Quantum"]);
  });

  it("organizers only get their assigned categories", () => {
    cache.categories = [{ id: "1", name: "Web" }, { id: "2", name: "Quantum" }];
    cache.users = [{ email: "o@t.com", role: "organizer", categories: ["Quantum"] }];
    login({ email: "o@t.com", role: "organizer", categories: ["Web"] });
    expect(myCategories()).toEqual(["Quantum"]); // live record wins over stale session
  });

  it("add keeps the list sorted; remove also strips it from organizers", async () => {
    cache.categories = [{ id: "1", name: "Web" }];
    cache.users = [{ email: "o@t.com", role: "organizer", categories: ["Web", "Blockchain"] }];
    api.post.mockResolvedValue({ id: "2", name: "Blockchain" });
    await addCategory("Blockchain");
    expect(getCategories()).toEqual(["Blockchain", "Web"]);
    api.del.mockResolvedValue({ ok: true });
    await removeCategory("2");
    expect(getCategories()).toEqual(["Web"]);
    expect(cache.users[0].categories).toEqual(["Web"]);
  });

  it("a failed add surfaces the server's message and leaves the list alone", async () => {
    cache.categories = [{ id: "1", name: "Web" }];
    api.post.mockRejectedValue(new Error('"Web" already exists.'));
    await expect(addCategory("web")).rejects.toThrow("already exists");
    expect(getCategories()).toEqual(["Web"]);
  });

  it("rename updates the list and re-fetches the data it cascades to", async () => {
    cache.categories = [{ id: "1", name: "Web" }];
    api.put.mockResolvedValue({ id: "1", name: "Web3" });
    api.get.mockResolvedValue([]);
    await renameCategory("1", "Web3");
    expect(getCategories()).toEqual(["Web3"]);
    const fetched = api.get.mock.calls.map((c) => c[0]).sort();
    expect(fetched).toEqual(["/api/announcements", "/api/hackathons", "/api/users"]);
  });
});

describe("deleting a hackathon archives it", () => {
  const seed = () => {
    cache.hackathons = [{ id: "h1", title: "H1", endDate: future, archived: false }];
    cache.registrations = [{ id: "r1", hackathonId: "h1", participantEmail: "p@t.com" }];
    cache.submissions = [{ id: "s1", hackathonId: "h1", participantEmail: "p@t.com" }];
    cache.announcements = [{ id: "a1", hackathonId: "h1" }];
  };

  it("marks it archived (reason: deleted) and keeps everything attached to it", async () => {
    seed();
    api.del.mockResolvedValue({ ok: true, archived: true, hackathon: { id: "h1", title: "H1", archived: true, archivedReason: "deleted" } });
    await deleteHackathon("h1");
    expect(cache.hackathons).toHaveLength(1);
    expect(cache.hackathons[0]).toMatchObject({ id: "h1", archived: true, archivedReason: "deleted" });
    expect(cache.registrations).toHaveLength(1);
    expect(cache.submissions).toHaveLength(1);
    expect(cache.announcements).toHaveLength(1);
  });

  it("flips it optimistically, then rolls back if the server refuses", async () => {
    seed();
    let rejectIt;
    api.del.mockReturnValue(new Promise((_, rej) => { rejectIt = rej; }));
    const p = deleteHackathon("h1");
    expect(cache.hackathons[0].archived).toBe(true);
    rejectIt(new Error("403"));
    await expect(p).rejects.toThrow("403");
    expect(cache.hackathons[0].archived).toBe(false);
  });

  it("archived hackathons stop counting towards a participant's join limit", () => {
    login({ email: "p@t.com", role: "participant" });
    cache.hackathons = [
      { id: "a", endDate: future, archived: false },
      { id: "b", endDate: future, archived: true, archivedReason: "deleted" },
      { id: "c", endDate: past }, // ended by date
    ];
    cache.registrations = ["a", "b", "c"].map((id) => ({ id: "r" + id, hackathonId: id, participantEmail: "p@t.com" }));
    expect(joinedCount("p@t.com")).toBe(1);
  });
});

describe("announcements as ads", () => {
  beforeEach(() => {
    login({ email: "o@t.com", role: "organizer" });
    cache.hackathons = [
      { id: "host", title: "Host", endDate: future },
      { id: "live", title: "Live", endDate: future },
      { id: "dead", title: "Dead", endDate: future, archived: true },
      { id: "old", title: "Old", endDate: past },
    ];
  });

  it("detects links and hides ads that point at archived/missing hackathons", () => {
    expect(adHasLink({ title: "x" })).toBe(false);
    expect(adHasLink({ linkUrl: "https://a.com" })).toBe(true);
    expect(isAdLive({ title: "plain" })).toBe(true);
    expect(isAdLive({ linkUrl: "https://a.com" })).toBe(true);
    expect(isAdLive({ linkedHackathonId: "live" })).toBe(true);
    expect(isAdLive({ linkedHackathonId: "dead" })).toBe(false);
    expect(isAdLive({ linkedHackathonId: "old" })).toBe(false);
    expect(isAdLive({ linkedHackathonId: "gone" })).toBe(false);
  });

  it("only offers active hackathons (other than the host) to promote", () => {
    expect(promotableHackathons("host").map((h) => h.id)).toEqual(["live"]);
  });

  it("sends only the three link fields to the API (no UI-only fields)", async () => {
    api.post.mockResolvedValue({ id: "n1" });
    await publishAnnouncement("host", "T", "M", { mode: "hackathon", linkedHackathonId: "live", linkUrl: "", linkLabel: " Join ", extra: 1 });
    const payload = api.post.mock.calls[0][1];
    expect(payload).toMatchObject({ hackathonId: "host", title: "T", message: "M", linkedHackathonId: "live", linkUrl: "", linkLabel: "Join" });
    expect(payload).not.toHaveProperty("mode");
    expect(payload).not.toHaveProperty("extra");
  });

  it("a plain announcement sends empty link fields", async () => {
    api.post.mockResolvedValue({ id: "n2" });
    await publishAnnouncement("host", "T", "M");
    expect(api.post.mock.calls[0][1]).toMatchObject({ linkedHackathonId: "", linkUrl: "", linkLabel: "" });
  });
});

describe("usersSummary", () => {
  it("counts roles/statuses, sign-ups, engagement, unassigned staff and uncovered categories", () => {
    const now = Date.now();
    cache.categories = [{ id: "1", name: "Web" }, { id: "2", name: "AI" }, { id: "3", name: "Mobile" }];
    cache.users = [
      { email: "admin@t.com", fullName: "Admin", role: "admin", status: "Active", createdAt: now - 40 * DAY },
      { email: "p1@t.com", fullName: "P1", role: "participant", status: "Active", createdAt: now - 1 * DAY },
      { email: "p2@t.com", fullName: "P2", role: "participant", status: "Active", createdAt: now - 10 * DAY },
      { email: "p3@t.com", fullName: "P3", role: "participant", status: "Blocked", createdAt: now - 50 * DAY },
      { email: "o1@t.com", fullName: "O1", role: "organizer", status: "Active", categories: ["Web"], createdAt: now - 2 * DAY },
      { email: "o2@t.com", fullName: "O2", role: "organizer", status: "Pending", categories: ["AI"], createdAt: now - 3 * DAY },
      { email: "j1@t.com", fullName: "J1", role: "judge", status: "Active", createdAt: now - 4 * DAY },
      { email: "j2@t.com", fullName: "J2", role: "judge", status: "Active", createdAt: now - 4 * DAY },
      { email: "m1@t.com", fullName: "M1", role: "mentor", status: "Rejected" }, // no createdAt
    ];
    cache.registrations = [{ participantEmail: "P1@t.com" }, { participantEmail: "p2@t.com" }];
    cache.submissions = [{ participantEmail: "p1@t.com" }];
    cache.assignments = [{ judgeEmail: "J1@t.com" }];
    cache.mentorAssignments = [];

    const s = usersSummary();
    expect(s.total).toBe(9);
    expect(s.byStatus).toEqual({ Active: 6, Pending: 1, Blocked: 1, Rejected: 1 });
    expect(s.byRole.find((r) => r.role === "participant")).toMatchObject({ total: 3, Active: 2, Blocked: 1 });
    expect(s.byRole.find((r) => r.role === "organizer")).toMatchObject({ total: 2, Active: 1, Pending: 1 });
    expect(s.byRole.reduce((n, r) => n + r.total, 0)).toBe(s.total);
    expect(s.signups7).toBe(5); // p1, o1, o2, j1, j2
    expect(s.signups30).toBe(6); // + p2
    expect(s.recent[0].email).toBe("p1@t.com"); // newest first
    expect(s.recent.every((u) => u.createdAt)).toBe(true);
    expect(s.pending.map((u) => u.email)).toEqual(["o2@t.com"]);
    expect(s.participants).toEqual({ total: 3, joined: 2, submitted: 1, inactive: 1 });
    expect(s.judgesUnassigned.map((u) => u.email)).toEqual(["j2@t.com"]);
    expect(s.mentorsUnassigned).toEqual([]); // the only mentor is Rejected, not active
    expect(s.uncoveredCategories.sort()).toEqual(["AI", "Mobile"]); // pending organizer doesn't count as coverage
  });

  it("copes with an empty platform", () => {
    const s = usersSummary();
    expect(s.total).toBe(0);
    expect(s.participants).toEqual({ total: 0, joined: 0, submitted: 0, inactive: 0 });
    expect(s.recent).toEqual([]);
  });
});
