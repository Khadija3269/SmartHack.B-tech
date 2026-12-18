import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("@/lib/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));
vi.mock("@/components/SiteHeader", () => ({ SiteHeader: () => null }));

import { api } from "@/lib/api";
import {
  cache, deleteSubmission, deleteUser, joinHackathon, joinProblem, joinWarning, judgeBreakdownFor,
  removeJudge, teamStatus,
} from "@/lib/store";
import { monthGrid, eventsOnDay } from "@/lib/calendar";
import Leaderboard from "./Leaderboard";
import Calendar from "./Calendar";
import { TeamPanel } from "./TeamPanel";
import { TeamsOverview } from "./TeamsOverview";
import { AcceptedFiles } from "./AcceptedFiles";

const session = (u) => sessionStorage.setItem("smarthack_session", JSON.stringify(u));
const wrap = (ui) => render(<MemoryRouter><Routes><Route path="/" element={ui} /></Routes></MemoryRouter>);

const ann = { email: "ann@t.com", fullName: "Ann", role: "participant", status: "Active" };
const bob = { email: "bob@t.com", fullName: "Bob", role: "participant", status: "Active" };

function seed() {
  cache.users = [
    ann, bob,
    { email: "j1@t.com", fullName: "Judge One", role: "judge", status: "Active" },
    { email: "j2@t.com", fullName: "Judge Two", role: "judge", status: "Active" },
    { email: "j3@t.com", fullName: "Judge Three", role: "judge", status: "Active" },
  ];
  cache.categories = [{ id: "c1", name: "Web" }];
  cache.hackathons = [
    { id: "h1", title: "Alpha", category: "Web", location: "A", startDate: "2099-03-01", endDate: "2099-03-03", submissionDeadline: "2099-03-02", teamSize: "2–3 members", timeline: [{ label: "Kickoff", date: "2099-03-01T09:00" }] },
    { id: "h2", title: "Beta", category: "Web", location: "B", startDate: "2099-03-02", endDate: "2099-03-05", teamSize: "1–4 members" },
  ];
  cache.registrations = [];
  cache.teams = [];
  cache.teamInvites = [];
  cache.submissions = [{ id: "s1", hackathonId: "h1", projectTitle: "Robo", participantEmail: "ann@t.com", teamMembers: "Ann", teamId: "" }];
  cache.scoringCriteria = [
    { id: "innovation", name: "Innovation", weight: 5 },
    { id: "design", name: "Design", weight: 5 },
  ];
  cache.assignments = [
    { hackathonId: "h1", judgeEmail: "j1@t.com" }, { hackathonId: "h1", judgeEmail: "j2@t.com" }, { hackathonId: "h1", judgeEmail: "j3@t.com" },
  ];
  cache.evaluations = [
    { id: "e1", submissionId: "s1", judgeEmail: "j1@t.com", feedback: "great", scores: { innovation: 4, design: 2 } },
    { id: "e2", submissionId: "s1", judgeEmail: "j2@t.com", feedback: "ok", scores: { innovation: 2, design: 4 } },
  ];
}

// Pages re-fetch on mount; answer each endpoint with whatever the test seeded in the cache.
const serveCache = () => api.get.mockImplementation(async (url) => ({
  "/api/teams": cache.teams, "/api/team-invites": cache.teamInvites, "/api/registrations": cache.registrations,
  "/api/submissions": cache.submissions, "/api/evaluations": cache.evaluations, "/api/users": cache.users,
  "/api/hackathons": cache.hackathons, "/api/assignments": cache.assignments, "/api/categories": cache.categories,
  "/api/scoring-config": { criteria: cache.scoringCriteria },
}[url] ?? []));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  seed();
  serveCache();
  api.del.mockResolvedValue({ ok: true });
  api.post.mockResolvedValue({});
});

describe("Leaderboard: every judge's evaluation and the average", () => {
  it("builds a per-judge breakdown with per-criterion and total averages", () => {
    const b = judgeBreakdownFor("s1");
    expect(b.rows.map((r) => [r.judgeName, r.total])).toEqual([["Judge One", 6], ["Judge Two", 6]]);
    expect(b.averages.perCriterion).toEqual({ innovation: 3, design: 3 });
    expect(b.averages.total).toBe(6);
    expect(b.pending).toEqual(["Judge Three"]); // assigned but hasn't scored yet
  });

  it("keeps a column for a criterion that was removed from the rubric after judging", () => {
    cache.evaluations[0].scores.legacy = 5;
    const b = judgeBreakdownFor("s1");
    expect(b.columns.map((c) => c.id)).toContain("legacy");
    expect(b.averages.perCriterion.legacy).toBe(5);
  });

  it("shows each judge's scores and the average row when a row is opened", async () => {
    wrap(<Leaderboard />);
    fireEvent.click(await screen.findByRole("button", { name: /Judge scores/ }));
    const table = screen.getByRole("table");
    expect(within(table).getByText("Judge One")).toBeInTheDocument();
    expect(within(table).getByText("Judge Two")).toBeInTheDocument();
    expect(within(table).getByText(/Average \(2 judges\)/)).toBeInTheDocument();
    expect(screen.getByText(/Still to evaluate: Judge Three/)).toBeInTheDocument();
  });
});

describe("Nothing a judge has evaluated can be removed", () => {
  it("won't delete an evaluated submission (and never calls the API)", async () => {
    await expect(deleteSubmission("s1")).rejects.toThrow(/evaluated by 2 judges/);
    expect(api.del).not.toHaveBeenCalled();
    expect(cache.submissions).toHaveLength(1);
  });
  it("will delete one nobody has scored", async () => {
    cache.submissions.push({ id: "s2", hackathonId: "h1" });
    await deleteSubmission("s2");
    expect(api.del).toHaveBeenCalledWith("/api/submissions/s2");
  });
  it("won't remove a judge who already scored, but can remove one who hasn't", async () => {
    await expect(removeJudge("h1", "j1@t.com")).rejects.toThrow(/already evaluated 1 project/);
    expect(api.del).not.toHaveBeenCalled();
    await removeJudge("h1", "j3@t.com");
    expect(api.del).toHaveBeenCalled();
  });
  it("won't delete a judge account that has scored", async () => {
    await expect(deleteUser("j2@t.com")).rejects.toThrow(/can't be deleted/);
    expect(api.del).not.toHaveBeenCalled();
  });
});

describe("Joining & team validation", () => {
  it("warns (but doesn't block) when a hackathon overlaps one you've already joined", async () => {
    session(ann);
    cache.registrations = [{ id: "r1", hackathonId: "h1", participantEmail: "ann@t.com" }];
    expect(joinProblem("h2")).toBeNull();
    expect(joinWarning("h2")).toMatch(/already registered for another hackathon during this period\. Are you sure you want to join\?/);
    expect(joinWarning("h2")).toMatch(/"Alpha"/);
    expect(() => joinHackathon("h2")).toThrow(/Are you sure you want to join/); // not confirmed yet
    api.post.mockResolvedValue({});
    serveCache();
    await joinHackathon("h2", { confirmOverlap: true });  // the participant chose to continue
    expect(api.post).toHaveBeenCalledWith("/api/registrations", expect.objectContaining({ hackathonId: "h2", confirmOverlap: true }));
  });
  it("requires a team of the right size before a team-only hackathon can be submitted", () => {
    session(ann);
    expect(teamStatus("h1")).toMatchObject({ ok: false });
    cache.teams = [{ id: "t1", hackathonId: "h1", name: "T", leaderEmail: "ann@t.com", members: ["ann@t.com"] }];
    expect(teamStatus("h1").problem).toMatch(/add 1 more member/);
    cache.teams[0].members.push("bob@t.com");
    expect(teamStatus("h1")).toMatchObject({ ok: true, count: 2 });
    cache.teams[0].members.push("c@t.com", "d@t.com");
    expect(teamStatus("h1").problem).toMatch(/at most 3/);
  });
  it("lets a solo participant submit when the hackathon allows teams of one", () => {
    session(ann);
    expect(teamStatus("h2")).toMatchObject({ ok: true });
  });
});

describe("TeamPanel", () => {
  const panel = () => wrap(<TeamPanel hackathon={cache.hackathons[0]} />);
  beforeEach(() => {
    session(ann);
    cache.registrations = [{ id: "r1", hackathonId: "h1", participantEmail: "ann@t.com" }];
  });

  it("shows nothing until you've joined the hackathon", () => {
    cache.registrations = [];
    panel();
    expect(screen.queryByTestId("team-panel")).not.toBeInTheDocument();
  });

  it("creates a team", async () => {
    api.post.mockResolvedValue({ id: "t1" });
    panel();
    fireEvent.change(await screen.findByLabelText("Team name"), { target: { value: "Rockets" } });
    fireEvent.click(screen.getByRole("button", { name: "Create team" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/api/teams", { hackathonId: "h1", name: "Rockets", isOpen: true }));
  });

  it("lists open teams with seats left, and shows full teams as full", async () => {
    cache.teams = [
      { id: "t2", hackathonId: "h1", name: "Open Team", leaderEmail: "bob@t.com", members: ["bob@t.com"], isOpen: true },
      { id: "t3", hackathonId: "h1", name: "Full Team", leaderEmail: "x@t.com", members: ["x@t.com", "y@t.com", "z@t.com"], isOpen: true },
    ];
    panel();
    const open = (await screen.findByText("Open Team")).closest("li");
    expect(within(open).getByRole("button", { name: "Join" })).toBeEnabled();
    const full = screen.getByText("Full Team").closest("li");
    expect(within(full).getByRole("button", { name: "Full" })).toBeDisabled();
  });

  it("lets the leader invite by email, and rejects a malformed address without calling the API", async () => {
    cache.teams = [{ id: "t1", hackathonId: "h1", name: "Rockets", leaderEmail: "ann@t.com", members: ["ann@t.com"], isOpen: true }];
    panel();
    const input = await screen.findByLabelText("Teammate email");
    fireEvent.change(input, { target: { value: "nope" } });
    fireEvent.click(screen.getByRole("button", { name: "Send invite" }));
    expect(await screen.findByText(/valid email/i)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "Bob@T.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send invite" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/api/teams/t1/invite", { email: "bob@t.com" }));
  });

  it("shows the server's reason when an invite is refused", async () => {
    cache.teams = [{ id: "t1", hackathonId: "h1", name: "Rockets", leaderEmail: "ann@t.com", members: ["ann@t.com"], isOpen: true }];
    api.post.mockRejectedValueOnce(new Error("They're already on a team in this hackathon."));
    panel();
    fireEvent.change(await screen.findByLabelText("Teammate email"), { target: { value: "bob@t.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send invite" }));
    expect(await screen.findByText(/already on a team/)).toBeInTheDocument();
  });

  it("only offers leader controls to the leader", async () => {
    cache.teams = [{ id: "t1", hackathonId: "h1", name: "Rockets", leaderEmail: "bob@t.com", members: ["bob@t.com", "ann@t.com"], isOpen: true }];
    panel();
    await screen.findByText("Rockets");
    expect(screen.queryByLabelText("Teammate email")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Disband team" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Leave team" })).toBeInTheDocument();
  });

  it("locks the team once judging has started", async () => {
    cache.teams = [{ id: "t1", hackathonId: "h1", name: "Rockets", leaderEmail: "ann@t.com", members: ["ann@t.com"], isOpen: true }];
    cache.submissions[0].teamId = "t1"; // s1 already has two evaluations
    // Judging only counts once the hackathon is running, so make Alpha a running event.
    cache.hackathons[0] = { ...cache.hackathons[0], startDate: "2020-01-01", endDate: "2099-03-03" };
    panel();
    expect(await screen.findByText(/Judging has started/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Leave team" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Teammate email")).not.toBeInTheDocument();
  });

  it("an invite lets a not-yet-registered participant accept (which registers them)", async () => {
    cache.registrations = [];
    cache.teams = [{ id: "t2", hackathonId: "h1", name: "Open Team", leaderEmail: "bob@t.com", members: ["bob@t.com"], isOpen: true }];
    cache.teamInvites = [{ id: "i1", teamId: "t2", hackathonId: "h1", email: "ann@t.com", invitedBy: "bob@t.com", status: "pending" }];
    api.post.mockResolvedValue({ registered: true });
    panel();
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/api/team-invites/i1/accept"));
  });
});

describe("Calendar", () => {
  it("builds six Sunday-first weeks and finds events, deadlines and milestones", () => {
    const grid = monthGrid(2099, 2); // March 2099
    expect(grid).toHaveLength(6);
    expect(grid[0]).toHaveLength(7);
    const days = grid.flat().filter((d) => d.inMonth);
    expect(days).toHaveLength(31);
    expect(eventsOnDay(cache.hackathons, "2099-03-02").filter((e) => e.kind === "event")).toHaveLength(2); // Alpha + Beta overlap
    expect(eventsOnDay(cache.hackathons, "2099-03-02").some((e) => e.kind === "deadline")).toBe(true);
    expect(eventsOnDay(cache.hackathons, "2099-03-01").find((e) => e.kind === "milestone")).toMatchObject({ label: "Kickoff", time: "09:00" });
    expect(eventsOnDay(cache.hackathons, "2099-03-06")).toHaveLength(0);
  });

  it("shows hackathons on their days, navigates months, and lists a day's details", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2099, 2, 10));
    wrap(<Calendar />);
    expect(await screen.findByRole("heading", { name: "March 2099" })).toBeInTheDocument();
    expect(screen.getAllByText("Alpha").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("gridcell", { name: /^2099-03-02/ }));
    const side = screen.getByLabelText("Selected day");
    const alphaLinks = within(side).getAllByRole("link", { name: "Alpha" }); // the event itself + its deadline
    expect(alphaLinks).toHaveLength(2);
    expect(alphaLinks[0]).toHaveAttribute("href", "/hackathon-details/h1");
    expect(within(side).getByRole("link", { name: "Beta" })).toBeInTheDocument();
    expect(within(side).getByText(/Submission deadline/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("heading", { name: "April 2099" })).toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe("Leaderboard: combined score and deleted judges", () => {
  it("reports the combined total of all judges next to the average", () => {
    const b = judgeBreakdownFor("s1");
    expect(b.combined).toBe(12); // 6 + 6
    expect(b.averages.total).toBe(6);
  });
  it("keeps showing a judge's name from the evaluation even if their account no longer exists", () => {
    cache.users = cache.users.filter((u) => u.email !== "j1@t.com");
    cache.evaluations[0].judgeName = "Judge One";
    const names = judgeBreakdownFor("s1").rows.map((r) => r.judgeName);
    expect(names).toContain("Judge One");
  });
  it("shows the combined score under an opened leaderboard row", async () => {
    wrap(<Leaderboard />);
    fireEvent.click(await screen.findByRole("button", { name: /Judge scores/ }));
    expect(screen.getByText(/Combined score of all 2 judges/)).toBeInTheDocument();
  });
});

describe("Organizer view of teams", () => {
  it("lists teams with size validity and project status", () => {
    cache.registrations = [
      { hackathonId: "h1", participantEmail: "ann@t.com" }, { hackathonId: "h1", participantEmail: "bob@t.com" },
      { hackathonId: "h1", participantEmail: "cat@t.com" },
    ];
    cache.teams = [
      { id: "t1", hackathonId: "h1", name: "Solo Squad", leaderEmail: "ann@t.com", members: ["ann@t.com"], isOpen: true },
      { id: "t2", hackathonId: "h1", name: "Duo", leaderEmail: "bob@t.com", members: ["bob@t.com", "cat@t.com"], isOpen: true },
    ];
    cache.submissions[0].teamId = "t2"; // scored by 2 judges
    wrap(<TeamsOverview hackathon={cache.hackathons[0]} />);
    expect(screen.getByText(/Teams \(2\)/)).toBeInTheDocument();
    const solo = screen.getByText("Solo Squad").closest("li");
    expect(solo).toHaveTextContent("size not valid");
    expect(solo).toHaveTextContent("No project yet");
    const duo = screen.getByText("Duo").closest("li");
    expect(duo).toHaveTextContent("valid size");
    expect(duo).toHaveTextContent("Project: Robo · judged by 2");
  });
});

describe("Submission file types are clearly stated", () => {
  it("lists every accepted type and the size limit", () => {
    render(<AcceptedFiles />);
    const box = screen.getByTestId("accepted-files");
    for (const ext of [".pdf", ".docx", ".pptx", ".zip", ".png", ".jpg", ".txt"]) expect(box).toHaveTextContent(ext);
    expect(box).toHaveTextContent("8 MB");
    expect(box).toHaveTextContent(".exe");
  });
});
