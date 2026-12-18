// Per-tab login sessions.
//
// The logged-in user (and their JWT) is kept in sessionStorage, which the browser keeps
// separately for every tab. So one tab can be signed in as an Admin while another tab on the
// same laptop is signed in as a Mentor, and logging in/out in one tab never changes the others.
// Different laptops/devices are independent anyway: the server is stateless (JWT), so any number
// of devices can be signed in at the same time with the same or different accounts.
//
// Convenience: a brand-new tab starts signed in as the account that was last used to log in on
// this browser ("last login"), and from then on it is independent: log out in that tab and sign
// in as someone else to test another role side by side.
export const SESSION_KEY = "smarthack_session";
const LAST_KEY = "smarthack_last_session";

const hasWindow = () => typeof window !== "undefined";
const safe = (fn, fallback = null) => { try { return fn(); } catch { return fallback; } };

export function getSession() {
  if (!hasWindow()) return null;
  const own = safe(() => JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null"));
  if (own) return own;
  // New tab: adopt the most recent login once, then keep it as this tab's own session.
  const last = safe(() => JSON.parse(localStorage.getItem(LAST_KEY) || "null"));
  if (last && !safe(() => sessionStorage.getItem(SESSION_KEY + "_out"))) {
    safe(() => sessionStorage.setItem(SESSION_KEY, JSON.stringify(last)));
    return last;
  }
  return null;
}

// Save this tab's session. `remember` also makes it the account new tabs start with.
export function setSession(session, { remember = true } = {}) {
  if (!hasWindow()) return;
  safe(() => sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)));
  safe(() => sessionStorage.removeItem(SESSION_KEY + "_out"));
  if (remember) safe(() => localStorage.setItem(LAST_KEY, JSON.stringify(session)));
}

// Update the signed-in user's details (e.g. after editing the profile) without changing which
// account new tabs use — unless this tab is that account.
export function updateSession(session) {
  if (!hasWindow()) return;
  safe(() => sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)));
  const last = safe(() => JSON.parse(localStorage.getItem(LAST_KEY) || "null"));
  if (last && last.email === session.email) safe(() => localStorage.setItem(LAST_KEY, JSON.stringify(session)));
}

// Log this tab out. Other tabs stay signed in. New tabs won't reuse this account any more.
export function clearSession() {
  if (!hasWindow()) return;
  const mine = safe(() => JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null"));
  safe(() => sessionStorage.removeItem(SESSION_KEY));
  safe(() => sessionStorage.setItem(SESSION_KEY + "_out", "1")); // don't re-adopt "last login" in this tab
  const last = safe(() => JSON.parse(localStorage.getItem(LAST_KEY) || "null"));
  if (last && mine && last.email === mine.email && last.token === mine.token) safe(() => localStorage.removeItem(LAST_KEY));
  // Sessions saved by older versions of HackHub (shared by all tabs) are no longer used.
  safe(() => localStorage.removeItem(SESSION_KEY));
}

export const sessionToken = () => getSession()?.token || null;
