import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";

const respond = (status, body) =>
  vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body });

describe("api: rejected login tokens", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.setItem("smarthack_session", JSON.stringify({ email: "a@t.com", token: "stale" }));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

  it("clears the dead session and explains in plain words", async () => {
    vi.stubGlobal("fetch", respond(401, { error: "Invalid or expired token." }));
    await expect(api.post("/api/hackathons", {})).rejects.toMatchObject({
      message: "Your session has expired. Please log in again.",
      sessionExpired: true,
    });
    expect(sessionStorage.getItem("smarthack_session")).toBeNull();
  });

  it("sends the saved token with every request", async () => {
    const f = respond(200, []);
    vi.stubGlobal("fetch", f);
    await api.get("/api/teams");
    expect(f.mock.calls[0][1].headers.Authorization).toBe("Bearer stale");
  });

  it("leaves other errors (and logged-out 401s) alone", async () => {
    vi.stubGlobal("fetch", respond(400, { error: "Nope", errors: ["a", "b"] }));
    await expect(api.post("/x", {})).rejects.toMatchObject({ message: "Nope", errors: ["a", "b"] });
    expect(sessionStorage.getItem("smarthack_session")).not.toBeNull();
    sessionStorage.clear();
    vi.stubGlobal("fetch", respond(401, { error: "Missing auth token." }));
    await expect(api.get("/x")).rejects.toMatchObject({ message: "Missing auth token." });
  });
});
