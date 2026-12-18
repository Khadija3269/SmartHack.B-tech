import { beforeEach, describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { getAvatar, moveAvatar, removeAvatar, setAvatar } from "./avatar";
import { SidebarProfile } from "@/components/SidebarProfile";

const IMG = "data:image/png;base64,iVBORw0KGgo=";
const login = (u) => sessionStorage.setItem("smarthack_session", JSON.stringify(u));

beforeEach(() => localStorage.clear());

describe("avatar storage", () => {
  it("stores per email, case-insensitively, and can remove", () => {
    expect(setAvatar("Ann@T.com", IMG)).toBe(true);
    expect(getAvatar("ann@t.com")).toBe(IMG);
    expect(getAvatar("bob@t.com")).toBeNull();
    removeAvatar("ann@t.com");
    expect(getAvatar("Ann@T.com")).toBeNull();
  });
  it("still finds a picture saved by the old code under the exact-case key", () => {
    localStorage.setItem("smarthack_avatar_Ann@T.com", IMG);
    expect(getAvatar("Ann@T.com")).toBe(IMG);
  });
  it("moves with the user when the email changes", () => {
    setAvatar("old@t.com", IMG);
    moveAvatar("old@t.com", "new@t.com");
    expect(getAvatar("new@t.com")).toBe(IMG);
    expect(getAvatar("old@t.com")).toBeNull();
  });
});

describe("sidebar picture (every role)", () => {
  for (const role of ["admin", "organizer", "judge", "mentor", "participant"]) {
    it(`shows the picture for a ${role}, and the initial when there is none`, () => {
      login({ email: "u@t.com", fullName: "Uma", role, status: "Active" });
      const { unmount } = render(<SidebarProfile />);
      expect(screen.queryByRole("img")).not.toBeInTheDocument();
      expect(screen.getByText("U")).toBeInTheDocument();
      unmount();
      setAvatar("u@t.com", IMG);
      render(<SidebarProfile />);
      expect(screen.getByRole("img", { name: /Uma's profile picture/ })).toHaveAttribute("src", IMG);
    });
  }

  it("updates live when the picture is changed or removed in Settings", () => {
    login({ email: "u@t.com", fullName: "Uma", role: "admin", status: "Active" });
    render(<SidebarProfile />);
    expect(screen.getByText("U")).toBeInTheDocument();
    act(() => { setAvatar("u@t.com", IMG); });
    expect(screen.getByRole("img")).toHaveAttribute("src", IMG);
    act(() => { removeAvatar("u@t.com"); });
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("doesn't show someone else's picture", () => {
    setAvatar("other@t.com", IMG);
    login({ email: "u@t.com", fullName: "Uma", role: "admin", status: "Active" });
    render(<SidebarProfile />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
