import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import HackathonCreated from "./HackathonCreated";

const login = (role) => sessionStorage.setItem("smarthack_session", JSON.stringify({ email: "u@t.com", role }));
const renderPage = () => render(<MemoryRouter><HackathonCreated /></MemoryRouter>);

beforeEach(() => localStorage.clear());

describe("After creating a hackathon, 'back' returns to your own dashboard", () => {
  it.each([
    ["admin", "/admin-dashboard"],
    ["organizer", "/organizer-dashboard"],
  ])("%s → %s", (role, path) => {
    login(role);
    renderPage();
    expect(screen.getByRole("link", { name: "Back to Dashboard" })).toHaveAttribute("href", path);
    expect(screen.getByRole("link", { name: "←" })).toHaveAttribute("href", path);
  });
});
