import { describe, it, expect, vi, beforeEach } from "vitest";

const SESSION_KEY = "smarthack_session";

// Mock the network layer and side effects so these tests exercise auth.js's
// own logic (payload shape, session storage) without hitting a real server.
vi.mock("./api", () => ({ api: { post: vi.fn() } }));
vi.mock("./notifications", () => ({ notifyUserRegistered: vi.fn() }));
vi.mock("./store", () => ({ cache: { users: [] }, refreshUsers: vi.fn(() => Promise.resolve()) }));

import { api } from "./api";
import { login, logout, saveUser, currentUser } from "./auth";

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("register (saveUser)", () => {
  it("posts the expected fields to /api/register and returns the created user", async () => {
    const created = { id: "u1", name: "Jane Doe", email: "jane@test.com", role: "participant" };
    api.post.mockResolvedValueOnce(created);

    const result = await saveUser({
      fullName: "Jane Doe",
      email: "jane@test.com",
      password: "secret123",
      role: "participant",
      organization: "SQU",
    });

    expect(api.post).toHaveBeenCalledWith("/api/register", expect.objectContaining({
      name: "Jane Doe",
      email: "jane@test.com",
      password: "secret123",
      role: "participant",
      organization: "SQU",
    }));
    expect(result).toEqual(created);
  });

  it("rejects when the server rejects the registration (e.g. duplicate email)", async () => {
    api.post.mockRejectedValueOnce(new Error("Email already registered"));

    await expect(
      saveUser({ fullName: "Jane", email: "dup@test.com", password: "x", role: "participant" })
    ).rejects.toThrow("Email already registered");
  });
});

describe("login", () => {
  it("stores the session (with token) on successful login", async () => {
    api.post.mockResolvedValueOnce({
      token: "jwt-abc",
      user: { id: "u1", name: "Jane Doe", email: "jane@test.com", role: "participant" },
    });

    const result = await login("jane@test.com", "secret123");

    expect(api.post).toHaveBeenCalledWith("/api/login", { email: "jane@test.com", password: "secret123" });
    expect(result.token).toBe("jwt-abc");
    expect(result.fullName).toBe("Jane Doe");

    const stored = JSON.parse(sessionStorage.getItem(SESSION_KEY));
    expect(stored.email).toBe("jane@test.com");
    expect(stored.token).toBe("jwt-abc");
  });

  it("does not store a session when login fails (wrong password)", async () => {
    api.post.mockRejectedValueOnce(new Error("Invalid credentials"));

    await expect(login("jane@test.com", "wrong")).rejects.toThrow("Invalid credentials");
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it("currentUser reflects the session created by login, and nothing before it", async () => {
    expect(currentUser()).toBeNull();

    api.post.mockResolvedValueOnce({
      token: "jwt-xyz",
      user: { id: "u2", name: "Sam", email: "sam@test.com", role: "judge" },
    });
    await login("sam@test.com", "pw");

    expect(currentUser().email).toBe("sam@test.com");
    expect(currentUser().role).toBe("judge");
  });
});

describe("logout", () => {
  it("clears the stored session", async () => {
    api.post.mockResolvedValueOnce({
      token: "jwt-abc",
      user: { id: "u1", name: "Jane", email: "jane@test.com", role: "participant" },
    });
    await login("jane@test.com", "secret123");
    expect(currentUser()).not.toBeNull();

    logout();

    expect(currentUser()).toBeNull();
  });
});

describe("independent sessions per tab", () => {
  it("a session saved in one tab is not overwritten by another tab's login", async () => {
    // Tab A logs in as an admin.
    api.post.mockResolvedValueOnce({ token: "t-admin", user: { id: "a", name: "Admin", email: "admin@t.com", role: "admin" } });
    await login("admin@t.com", "pw");
    const tabA = sessionStorage.getItem(SESSION_KEY);
    // Simulate tab B: its own (empty) sessionStorage, same localStorage.
    sessionStorage.clear();
    sessionStorage.setItem(SESSION_KEY + "_out", "1"); // tab B starts signed out
    expect(currentUser()).toBeNull();
    api.post.mockResolvedValueOnce({ token: "t-mentor", user: { id: "m", name: "Mentor", email: "mentor@t.com", role: "mentor" } });
    await login("mentor@t.com", "pw");
    expect(currentUser().role).toBe("mentor");
    // Back in tab A, it is still the admin.
    sessionStorage.setItem(SESSION_KEY, tabA);
    expect(currentUser().role).toBe("admin");
    expect(currentUser().token).toBe("t-admin");
  });

  it("logging out in one tab leaves the other tab signed in", async () => {
    api.post.mockResolvedValueOnce({ token: "t1", user: { id: "p", name: "P", email: "p@t.com", role: "participant" } });
    await login("p@t.com", "pw");
    const tabA = sessionStorage.getItem(SESSION_KEY);
    logout(); // tab B (same account) logs out
    expect(currentUser()).toBeNull();
    sessionStorage.clear();
    sessionStorage.setItem(SESSION_KEY, tabA); // tab A
    expect(currentUser().email).toBe("p@t.com");
  });
});
