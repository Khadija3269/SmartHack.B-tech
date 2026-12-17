import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

import { api } from "@/lib/api";
import { cache, mentorAssignmentOverview } from "@/lib/store";
import JudgeHistory from "./JudgeHistory";
import MentorAssignments from "./MentorAssignments";

const admin = { email: "admin@t.com", fullName: "Admin", role: "admin", status: "Active" };
const webMentor = { email: "m1@t.com", fullName: "Web Mentor", role: "mentor", status: "Active", categories: ["Web"] };
const aiMentor = { email: "m2@t.com", fullName: "AI Mentor", role: "mentor", status: "Active", categories: ["AI"] };
const hackathons = [
  { id: "h1", title: "Web Hack", category: "Web", categories: ["Web"], startDate: "2099-03-01", endDate: "2099-03-03", location: "Muscat" },
  { id: "h2", title: "AI Hack", category: "AI", categories: ["AI"], startDate: "2099-04-01", endDate: "2099-04-03", location: "Muscat" },
];
const questions = [
  { id: "q1", hackathonId: "h1", question: "How do we deploy?", answer: "Use Render.", answererEmail: "m1@t.com", answererRole: "mentor" },
  { id: "q2", hackathonId: "h1", question: "Can we use a template?", answer: "" },
];

let state;
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("smarthack_session", JSON.stringify(admin));
  state = { mentorAssignments: [{ id: "ma1", hackathonId: "h1", mentorEmail: "m1@t.com" }] };
  api.get.mockImplementation((url) => {
    if (url.startsWith("/api/hackathons")) return Promise.resolve(hackathons);
    if (url.startsWith("/api/mentor-assignments")) return Promise.resolve(state.mentorAssignments);
    if (url.startsWith("/api/users")) return Promise.resolve([admin, webMentor, aiMentor]);
    if (url.startsWith("/api/questions")) return Promise.resolve(questions);
    return Promise.resolve([]);
  });
  cache.users = [admin, webMentor, aiMentor];
  cache.hackathons = hackathons;
  cache.mentorAssignments = state.mentorAssignments;
  cache.questions = questions;
});

describe("mentorAssignmentOverview", () => {
  it("shows each hackathon's mentor, category fit and unanswered questions", () => {
    const rows = mentorAssignmentOverview();
    const web = rows.find((r) => r.hackathon.id === "h1");
    const ai = rows.find((r) => r.hackathon.id === "h2");
    expect(web.mentor.name).toBe("Web Mentor");
    expect(web.mentor.matches).toEqual(["Web"]);
    expect(web.unanswered).toBe(1);
    expect(web.answeredByMentor).toBe(1);
    expect(ai.mentor).toBeNull();
    // only mentors in the hackathon's category are offered
    expect(ai.eligible.map((u) => u.email)).toEqual(["m2@t.com"]);
  });
});

describe("Mentor Assignments page", () => {
  it("assigns a mentor to a hackathon that has none", async () => {
    api.post.mockImplementation((url, body) => {
      state.mentorAssignments = [...state.mentorAssignments, { id: "ma2", ...body }];
      return Promise.resolve({ id: "ma2", ...body });
    });
    render(<MemoryRouter><MentorAssignments /></MemoryRouter>);
    expect(await screen.findByText("⚠️ No mentor assigned yet.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Mentor for AI Hack"), { target: { value: "m2@t.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Assign mentor" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/api/mentor-assignments", { hackathonId: "h2", mentorEmail: "m2@t.com" }));
    expect(await screen.findByText(/AI Mentor is now the mentor of "AI Hack"/)).toBeInTheDocument();
  });
});

describe("Judge History page", () => {
  it("searches judges and opens one judge's history", async () => {
    api.get.mockImplementation((url) => {
      if (url.startsWith("/api/judges?")) return Promise.resolve([
        { email: "j1@t.com", fullName: "Judge One", status: "Active", categories: ["Web"], specializations: [], hackathonsCount: 1, evaluationsCount: 2, averageScore: 24.5, pendingRequests: 0, declinedRequests: 0, lastActive: Date.now() },
      ]);
      if (url.startsWith("/api/judges/")) return Promise.resolve({
        judge: { email: "j1@t.com", fullName: "Judge One", createdAt: "2026-01-01" },
        hackathons: [{ id: "h1", title: "Web Hack", startDate: "2099-03-01", endDate: "2099-03-03", status: "Upcoming", request: "accepted", evaluated: 2, submissions: 3, averageScore: 24.5 }],
        recent: [{ at: Date.now(), kind: 'Evaluated "Smart Bin" — 25 pts', hackathon: "Web Hack", text: "Great demo" }],
        certificates: 1, evaluations: 2,
      });
      return Promise.resolve([]);
    });
    render(<MemoryRouter><JudgeHistory /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Judge One/ }));
    expect(await screen.findByText(/Evaluated "Smart Bin"/)).toBeInTheDocument();
    expect(screen.getByText("2/3")).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith("/api/judges/j1%40t.com/history");
  });
});
