import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

import { api } from "@/lib/api";
import {
  cache, judgesForHackathon, myPendingJudgeRequests, rankedJudgesFor, eligibleMentorsFor, staffInCategory,
} from "@/lib/store";
import { JudgeRequests } from "./JudgeRequests";

const judge = { email: "j1@t.com", fullName: "Judge One", role: "judge", status: "Active", categories: ["Web"] };
const aiJudge = { email: "j2@t.com", fullName: "AI Judge", role: "judge", status: "Active", categories: ["AI"] };
const mentor = { email: "m1@t.com", fullName: "Web Mentor", role: "mentor", status: "Active", categories: ["Web"] };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("smarthack_session", JSON.stringify(judge));
  cache.users = [judge, aiJudge, mentor];
  cache.hackathons = [{ id: "h1", title: "Web Hack", category: "Web", categories: ["Web"], startDate: "2099-03-01", endDate: "2099-03-03", location: "Muscat" }];
  cache.assignments = [{ id: "a1", hackathonId: "h1", judgeEmail: "j1@t.com", status: "pending", requestedAt: "2099-01-01" }];
  cache.mentorAssignments = [];
});

describe("judges & mentors belong to categories", () => {
  it("only offers judges and mentors from the hackathon's categories", () => {
    expect(rankedJudgesFor("h1").map((r) => r.user.email)).toEqual(["j1@t.com"]);
    expect(eligibleMentorsFor("h1").map((m) => m.email)).toEqual(["m1@t.com"]);
    expect(staffInCategory("AI", "judge").map((u) => u.email)).toEqual(["j2@t.com"]);
  });

  it("a pending request doesn't count as a judge until accepted", () => {
    expect(judgesForHackathon("h1")).toEqual([]);
    expect(myPendingJudgeRequests()).toHaveLength(1);
    cache.assignments[0].status = "accepted";
    expect(judgesForHackathon("h1")).toEqual(["j1@t.com"]);
  });
});

describe("JudgeRequests", () => {
  const renderIt = (onAnswered = () => {}) =>
    render(<MemoryRouter><JudgeRequests requests={myPendingJudgeRequests()} onAnswered={onAnswered} /></MemoryRouter>);

  it("accepts a request", async () => {
    api.post.mockResolvedValueOnce({ ...cache.assignments[0], status: "accepted" });
    const onAnswered = vi.fn();
    renderIt(onAnswered);
    fireEvent.click(screen.getByRole("button", { name: /Accept/ }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/api/assignments/a1/respond", { decision: "accept", reason: "" }));
    expect(await screen.findByText(/You're now a judge for "Web Hack"/)).toBeInTheDocument();
    expect(onAnswered).toHaveBeenCalled();
  });

  it("requires a reason to decline", async () => {
    api.post.mockResolvedValueOnce({ ...cache.assignments[0], status: "declined" });
    renderIt();
    fireEvent.click(screen.getByRole("button", { name: /Decline/ }));
    const send = screen.getByRole("button", { name: "Send decline" });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Why are you declining/), { target: { value: "short" } });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Why are you declining/), { target: { value: "I'm travelling on those dates." } });
    fireEvent.click(send);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/api/assignments/a1/respond", { decision: "decline", reason: "I'm travelling on those dates." }));
    expect(await screen.findByText(/The organizer has been told why/)).toBeInTheDocument();
  });
});
