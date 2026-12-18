import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));
vi.mock("@/components/SiteHeader", () => ({ SiteHeader: () => null }));
vi.mock("@/components/ShareButtons", () => ({ ShareButtons: () => null }));

import { api } from "@/lib/api";
import { cache } from "@/lib/store";
import ManageHackathons from "./ManageHackathons";
import Register from "./Register";
import CreateHackathon from "./CreateHackathon";
import HackathonDetails from "./HackathonDetails";
import { Route, Routes } from "react-router-dom";

const future = "2099-12-31";
const login = (u) => sessionStorage.setItem("smarthack_session", JSON.stringify(u));
const wrap = (ui, path = "/") => render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);

function seed() {
  cache.categories = [{ id: "c1", name: "Web" }, { id: "c2", name: "Quantum" }];
  cache.users = [{ email: "admin@t.com", fullName: "Admin", role: "admin", status: "Active" }];
  cache.hackathons = [
    { id: "h1", title: "Alpha Hack", category: "Web", startDate: "2099-01-01", endDate: future, location: "A", description: "d" },
    { id: "h2", title: "Beta Hack", category: "Quantum", startDate: "2099-02-01", endDate: future, location: "B", description: "d" },
  ];
  cache.registrations = [{ id: "r1", hackathonId: "h1", participantEmail: "p@t.com" }];
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  seed();
  login({ email: "admin@t.com", role: "admin", fullName: "Admin" });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  api.get.mockImplementation(async (path) => {
    if (path === "/api/hackathons") return cache.hackathons;
    if (path === "/api/users") return cache.users;
    if (path === "/api/announcements") return cache.announcements;
    if (path === "/api/categories") return cache.categories;
    if (path === "/api/registrations") return cache.registrations;
    if (path === "/api/teams") return cache.teams;
    return [];
  });
});

describe("ManageHackathons: delete archives", () => {
  it("Delete moves the hackathon to the Archived tab as 'Deleted' and offers Restore", async () => {
    api.del.mockImplementation(async (path) => {
      expect(path).toBe("/api/hackathons/h1");
      return { ok: true, archived: true, hackathon: { ...cache.hackathons[0], archived: true, archivedReason: "deleted", archivedAt: new Date().toISOString(), archivedBy: "admin@t.com" } };
    });
    wrap(<ManageHackathons />);
    const card = (await screen.findByText("Alpha Hack")).closest("div.grid");
    fireEvent.click(within(card).getByRole("button", { name: "Delete" }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/moved to the archive/));

    await waitFor(() => expect(screen.queryByText("Alpha Hack")).not.toBeInTheDocument()); // gone from Active
    expect(await screen.findByText(/deleted and moved to the archive/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Archived \(1\)/ }));
    const archivedCard = (await screen.findByText("Alpha Hack")).closest("div.grid");
    expect(within(archivedCard).getByText("Deleted")).toBeInTheDocument();
    expect(within(archivedCard).getByRole("button", { name: "Restore" })).toBeInTheDocument();
    expect(within(archivedCard).queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    expect(cache.registrations).toHaveLength(1); // nothing was destroyed
  });

  it("if the server refuses, the hackathon stays active and the error is shown", async () => {
    api.del.mockRejectedValue(new Error("You can only manage hackathons in your assigned categories."));
    wrap(<ManageHackathons />);
    const card = (await screen.findByText("Alpha Hack")).closest("div.grid");
    fireEvent.click(within(card).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/only manage hackathons in your assigned/)).toBeInTheDocument();
    expect(screen.getByText("Alpha Hack")).toBeInTheDocument();
  });

  it("cancelling the confirm does nothing", async () => {
    window.confirm.mockReturnValue(false);
    wrap(<ManageHackathons />);
    const card = (await screen.findByText("Alpha Hack")).closest("div.grid");
    fireEvent.click(within(card).getByRole("button", { name: "Delete" }));
    expect(api.del).not.toHaveBeenCalled();
  });

  it("the category filter shows admin-added categories", async () => {
    wrap(<ManageHackathons />);
    await screen.findByText("Alpha Hack");
    expect(screen.getByRole("option", { name: "Quantum" })).toBeInTheDocument();
  });
});

describe("ManageHackathons: ads", () => {
  it("publishes an ad linking to another hackathon", async () => {
    api.post.mockResolvedValue({ id: "n1", hackathonId: "h1", title: "Check Beta", message: "It's great", linkedHackathonId: "h2", linkLabel: "Join Beta" });
    wrap(<ManageHackathons />);
    const card = (await screen.findByText("Alpha Hack")).closest("div.grid");
    fireEvent.click(within(card).getByRole("button", { name: /\+ New announcement \/ ad/ }));
    fireEvent.change(within(card).getByPlaceholderText("Announcement title"), { target: { value: "Check Beta" } });
    fireEvent.change(within(card).getByPlaceholderText("Message"), { target: { value: "It's great" } });
    fireEvent.click(within(card).getByLabelText("Another hackathon"));
    const select = within(card).getAllByRole("combobox").find((s) => within(s).queryByText(/choose a hackathon to promote/));
    // the host itself (Alpha) must not be offered
    expect(within(select).queryByText(/Alpha Hack/)).not.toBeInTheDocument();
    fireEvent.change(select, { target: { value: "h2" } });
    fireEvent.change(within(card).getByPlaceholderText(/Button text/), { target: { value: "Join Beta" } });
    fireEvent.click(within(card).getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith("/api/announcements", expect.objectContaining({
      hackathonId: "h1", title: "Check Beta", linkedHackathonId: "h2", linkUrl: "", linkLabel: "Join Beta",
    }));
    expect(await screen.findByText("Ad published.")).toBeInTheDocument();
  });

  it("won't publish when a link type is chosen but no target is given", async () => {
    wrap(<ManageHackathons />);
    const card = (await screen.findByText("Alpha Hack")).closest("div.grid");
    fireEvent.click(within(card).getByRole("button", { name: /\+ New announcement \/ ad/ }));
    fireEvent.change(within(card).getByPlaceholderText("Announcement title"), { target: { value: "T" } });
    fireEvent.change(within(card).getByPlaceholderText("Message"), { target: { value: "M" } });
    fireEvent.click(within(card).getByLabelText("External link"));
    fireEvent.click(within(card).getByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/Enter the link for your ad/)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    // form stays open so nothing typed is lost
    expect(within(card).getByPlaceholderText("Announcement title")).toHaveValue("T");
  });

  it("a plain announcement is still just an announcement", async () => {
    api.post.mockResolvedValue({ id: "n2", hackathonId: "h1", title: "T", message: "M" });
    wrap(<ManageHackathons />);
    const card = (await screen.findByText("Alpha Hack")).closest("div.grid");
    fireEvent.click(within(card).getByRole("button", { name: /\+ New announcement \/ ad/ }));
    fireEvent.change(within(card).getByPlaceholderText("Announcement title"), { target: { value: "T" } });
    fireEvent.change(within(card).getByPlaceholderText("Message"), { target: { value: "M" } });
    fireEvent.click(within(card).getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1]).toMatchObject({ linkedHackathonId: "", linkUrl: "", linkLabel: "" });
    expect(await screen.findByText("Announcement published.")).toBeInTheDocument();
  });
});

describe("forms use the live category list", () => {
  it("organizer sign-up offers admin-added categories", async () => {
    localStorage.clear();
    wrap(<Register />);
    fireEvent.change(screen.getByDisplayValue("Participant"), { target: { value: "organizer" } });
    expect(await screen.findByRole("button", { name: "Quantum" })).toBeInTheDocument();
  });

  it("admin can create a hackathon in an admin-added category", async () => {
    wrap(<CreateHackathon />);
    await screen.findByRole("link", { name: "Add a category" });
    const opts = screen.getAllByRole("option").map((o) => o.textContent);
    expect(opts).toEqual(expect.arrayContaining(["Quantum", "Web"]));
    expect(screen.getByRole("link", { name: "Add a category" })).toHaveAttribute("href", "/manage-categories");
  });
});

describe("hackathon page", () => {
  it("shows ads (and hides ones pointing at an archived hackathon)", async () => {
    cache.hackathons.push({ id: "h3", title: "Closed Hack", category: "Web", endDate: future, archived: true });
    cache.announcements = [
      { id: "a1", hackathonId: "h1", title: "Plain note", message: "hello", createdAt: 3 },
      { id: "a2", hackathonId: "h1", title: "Go to Beta", message: "join", linkedHackathonId: "h2", linkLabel: "Join Beta", createdAt: 2 },
      { id: "a3", hackathonId: "h1", title: "Stale ad", message: "x", linkedHackathonId: "h3", createdAt: 1 },
    ];
    api.get.mockImplementation(async (path) => (path.startsWith("/api/announcements") ? cache.announcements : []));
    render(
      <MemoryRouter initialEntries={["/hackathon-details/h1"]}>
        <Routes><Route path="/hackathon-details/:id" element={<HackathonDetails />} /></Routes>
      </MemoryRouter>
    );
    expect(await screen.findByText("Plain note")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Join Beta/ })).toHaveAttribute("href", "/hackathon-details/h2");
    expect(screen.queryByText("Stale ad")).not.toBeInTheDocument();
  });

  it("explains when a hackathon was deleted", async () => {
    cache.hackathons[0] = { ...cache.hackathons[0], archived: true, archivedReason: "deleted" };
    api.get.mockResolvedValue([]);
    render(
      <MemoryRouter initialEntries={["/hackathon-details/h1"]}>
        <Routes><Route path="/hackathon-details/:id" element={<HackathonDetails />} /></Routes>
      </MemoryRouter>
    );
    expect(await screen.findByText(/removed by its organizers and is archived/)).toBeInTheDocument();
  });
});
