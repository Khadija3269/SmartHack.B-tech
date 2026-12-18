import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("@/lib/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));
// Keep the page chrome out of these tests.
vi.mock("@/components/SiteHeader", () => ({ SiteHeader: () => null }));
vi.mock("@/components/SidebarProfile", () => ({ SidebarProfile: () => null }));

import { api } from "@/lib/api";
import { cache } from "@/lib/store";
import { AdCard, AdLinkFields, EMPTY_AD_LINK, adLinkError } from "./AdCard";
import ManageCategories from "./ManageCategories";
import UsersSummary from "./UsersSummary";
import Archive from "./Archive";

const future = "2099-12-31";
const login = (u) => sessionStorage.setItem("smarthack_session", JSON.stringify(u));
const wrap = (ui, path = "/") => render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.get.mockResolvedValue([]);
  Object.assign(cache, {
    categories: [], users: [], hackathons: [], registrations: [], submissions: [],
    evaluations: [], assignments: [], mentorAssignments: [], questions: [], announcements: [],
  });
});

describe("AdCard", () => {
  beforeEach(() => {
    cache.hackathons = [{ id: "h2", title: "Other Hack", category: "AI", startDate: "2099-01-01", endDate: future }];
  });

  it("plain announcement has no ad badge or button", () => {
    wrap(<AdCard ad={{ id: "1", title: "Bring laptops", message: "Day one" }} />);
    expect(screen.getByText("Bring laptops")).toBeInTheDocument();
    expect(screen.queryByText("Ad")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("ad for another hackathon links to its details page with the custom button text", () => {
    wrap(<AdCard ad={{ id: "2", title: "Try this", message: "Fun", linkedHackathonId: "h2", linkLabel: "Register now" }} />);
    expect(screen.getByText("Ad")).toBeInTheDocument();
    expect(screen.getByText(/Other Hack/)).toBeInTheDocument();
    const a = screen.getByRole("link", { name: /Register now/ });
    expect(a).toHaveAttribute("href", "/hackathon-details/h2");
  });

  it("falls back to a default button label", () => {
    wrap(<AdCard ad={{ id: "3", title: "T", message: "M", linkedHackathonId: "h2" }} />);
    expect(screen.getByRole("link", { name: /View hackathon/ })).toBeInTheDocument();
  });

  it("external ad opens safely in a new tab", () => {
    wrap(<AdCard ad={{ id: "4", title: "T", message: "M", linkUrl: "https://example.com/x" }} />);
    const a = screen.getByRole("link", { name: /Learn more/ });
    expect(a).toHaveAttribute("href", "https://example.com/x");
    expect(a).toHaveAttribute("target", "_blank");
    expect(a.getAttribute("rel")).toMatch(/noopener/);
  });

  it("never renders a javascript: link, even if one is stored", () => {
    wrap(<AdCard ad={{ id: "5", title: "Evil", message: "M", linkUrl: "javascript:alert(1)" }} />);
    expect(screen.getByText("Evil")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("AdLinkFields / adLinkError", () => {
  it("validates that a chosen mode has a target", () => {
    expect(adLinkError(EMPTY_AD_LINK)).toBe("");
    expect(adLinkError({ ...EMPTY_AD_LINK, mode: "hackathon" })).toMatch(/Choose the hackathon/);
    expect(adLinkError({ ...EMPTY_AD_LINK, mode: "hackathon", linkedHackathonId: "x" })).toBe("");
    expect(adLinkError({ ...EMPTY_AD_LINK, mode: "url", linkUrl: "  " })).toMatch(/Enter the link/);
    expect(adLinkError({ ...EMPTY_AD_LINK, mode: "url", linkUrl: "a.com" })).toBe("");
  });

  it("lets the organizer switch to another hackathon and pick one (host excluded)", () => {
    cache.hackathons = [
      { id: "host", title: "Host", endDate: future },
      { id: "h2", title: "Promo", category: "AI", endDate: future },
      { id: "h3", title: "Archived", endDate: future, archived: true },
    ];
    const onChange = vi.fn();
    render(<AdLinkFields value={{ ...EMPTY_AD_LINK, mode: "hackathon" }} onChange={onChange} excludeId="host" />);
    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["— choose a hackathon to promote —", "Promo (AI)"]);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "h2" } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ mode: "hackathon", linkedHackathonId: "h2" }));
  });
});

describe("ManageCategories (admin)", () => {
  beforeEach(() => {
    login({ email: "admin@t.com", role: "admin", fullName: "Admin" });
    cache.categories = [{ id: "c1", name: "Web" }, { id: "c2", name: "Quantum" }];
    cache.hackathons = [{ id: "h1", title: "H", category: "Web", endDate: future }];
    cache.users = [{ email: "o@t.com", fullName: "Olive", role: "organizer", status: "Active", categories: ["Web"] }];
    api.get.mockImplementation(async (path) =>
      path === "/api/categories" ? cache.categories : path === "/api/hackathons" ? cache.hackathons : cache.users);
  });

  it("shows usage per category and blocks deleting one that's in use", async () => {
    wrap(<ManageCategories />);
    expect(await screen.findByText("Quantum")).toBeInTheDocument();
    expect(screen.getByText(/1 active · 0 archived hackathon/)).toBeInTheDocument();
    expect(screen.getByText(/Olive/)).toBeInTheDocument();
    expect(screen.getByText(/no organizer assigned/)).toBeInTheDocument();
    const deletes = screen.getAllByRole("button", { name: "Delete" });
    expect(deletes[0]).toBeDisabled();   // "Web" is used by a hackathon
    expect(deletes[1]).not.toBeDisabled(); // "Quantum" is unused
  });

  it("admin adds a new category", async () => {
    api.post.mockResolvedValue({ id: "c3", name: "Blockchain" });
    wrap(<ManageCategories />);
    await screen.findByText("Quantum");
    fireEvent.change(screen.getByLabelText("New category name"), { target: { value: "Blockchain" } });
    fireEvent.click(screen.getByRole("button", { name: /Add category/ }));
    expect(await screen.findByText("Blockchain")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith("/api/categories", { name: "Blockchain" });
    expect(await screen.findByText(/Added/)).toBeInTheDocument();
  });

  it("shows the server's error when adding fails", async () => {
    api.post.mockRejectedValue(new Error('"Web" already exists.'));
    wrap(<ManageCategories />);
    await screen.findByText("Quantum");
    fireEvent.change(screen.getByLabelText("New category name"), { target: { value: "web" } });
    fireEvent.click(screen.getByRole("button", { name: /Add category/ }));
    expect(await screen.findByText(/already exists/)).toBeInTheDocument();
  });

  it("redirects non-admins away", async () => {
    login({ email: "o@t.com", role: "organizer" });
    render(
      <MemoryRouter initialEntries={["/manage-categories"]}>
        <Routes>
          <Route path="/manage-categories" element={<ManageCategories />} />
          <Route path="/" element={<div>HOME</div>} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByText("HOME")).toBeInTheDocument();
  });
});

describe("UsersSummary (admin)", () => {
  it("renders the role table, pending banner and coverage warnings", async () => {
    login({ email: "admin@t.com", role: "admin", fullName: "Admin" });
    const now = Date.now();
    cache.categories = [{ id: "c1", name: "Web" }, { id: "c2", name: "AI" }];
    cache.users = [
      { email: "admin@t.com", fullName: "Admin", role: "admin", status: "Active", createdAt: now - 1000 },
      { email: "p@t.com", fullName: "Pat", role: "participant", status: "Active", createdAt: now - 2000 },
      { email: "m@t.com", fullName: "Mia Mentor", role: "mentor", status: "Pending", createdAt: now - 3000 },
    ];
    api.get.mockImplementation(async (path) => (path === "/api/users" ? cache.users : path === "/api/categories" ? cache.categories : []));
    wrap(<UsersSummary />);
    expect(await screen.findByText("Users by role & status")).toBeInTheDocument();
    expect(screen.getByText(/1 application waiting for review/)).toBeInTheDocument();
    expect(screen.getByText(/Mia Mentor \(mentor\)/)).toBeInTheDocument();
    expect(screen.getByText("Participant engagement")).toBeInTheDocument();
    expect(screen.getByText("Not joined any yet")).toBeInTheDocument();
    expect(screen.getByText("Web, AI")).toBeInTheDocument(); // uncovered categories
    expect(screen.getByText("Most recent sign-ups")).toBeInTheDocument();
  });
});

describe("Archive page", () => {
  it("lists deleted hackathons with a Deleted badge and category filter includes custom categories", async () => {
    cache.categories = [{ id: "c1", name: "Quantum" }];
    cache.hackathons = [
      { id: "h1", title: "Gone Hack", category: "Quantum", endDate: future, archived: true, archivedReason: "deleted", archivedAt: "2026-10-01T00:00:00.000Z", location: "X" },
      { id: "h2", title: "Ended Hack", category: "Quantum", endDate: "2000-01-01", location: "Y" },
      { id: "h3", title: "Running", category: "Quantum", endDate: future, location: "Z" },
    ];
    api.get.mockImplementation(async (path) => (path === "/api/hackathons" ? cache.hackathons : []));
    wrap(<Archive />);
    expect(await screen.findByText("Gone Hack")).toBeInTheDocument();
    expect(screen.getByText("Deleted")).toBeInTheDocument();
    expect(screen.getByText(/Deleted: /)).toBeInTheDocument();
    expect(screen.getByText("Ended Hack")).toBeInTheDocument();
    expect(screen.queryByText("Running")).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Quantum" })).toBeInTheDocument();
  });
});
