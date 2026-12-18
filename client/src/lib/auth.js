import { api } from "./api";
import { cache, refreshUsers } from "./store";
import { notifyUserRegistered } from "./notifications";
import { getSession, setSession, updateSession, clearSession } from "./session";

const isBrowser = () => typeof window !== "undefined";

// The user signed in *in this tab* (each tab/device has its own session — see lib/session.js).
export function currentUser() {
  if (!isBrowser()) return null;
  return getSession();
}

export function getUsers() {
  return cache.users.slice();
}

export async function saveUser(user) {
  const created = await api.post("/api/register", {
    name: user.fullName || user.name,
    email: user.email,
    password: user.password,
    role: user.role,
    organization: user.organization,
    bio: user.bio,
    experience: user.experience,
    reason: user.reason,
    cvName: user.cvName,
    cvData: user.cvData,
    categories: user.categories,
    specializations: user.specializations,
  });
  await refreshUsers();
  notifyUserRegistered(cache.users, created);
  return created;
}

export async function login(email, password) {
  const { user, token } = await api.post("/api/login", { email, password });
  // shape match with old code (fullName), plus the JWT so protected
  // requests (create/edit hackathon, publish announcement, etc.) work.
  const stored = { ...user, fullName: user.fullName || user.name, token };
  setSession(stored);
  return stored;
}

export function logout() {
  if (!isBrowser()) return;
  clearSession();
}

export function dashboardPathFor(role) {
  switch (role) {
    case "participant": return "/participant-dashboard";
    case "judge":       return "/judge-dashboard";
    case "organizer":   return "/organizer-dashboard";
    case "mentor":      return "/mentor-dashboard";
    case "admin":       return "/admin-dashboard";
    default:            return "/";
  }
}

// Forgot-password helpers (demo, no email)
export async function resetPassword(email, newPassword, code) {
  return api.post("/api/reset-password", { email, newPassword, code });
}
export async function changePassword(email, oldPassword, newPassword) {
  return api.post("/api/change-password", { email, oldPassword, newPassword });
}
export async function updateProfile(currentEmail, patch) {
  const updated = await api.patch(`/api/users/${encodeURIComponent(currentEmail)}/profile`, patch);
  await refreshUsers();
  const me = currentUser();
  if (me && me.email === currentEmail) {
    const next = { ...me, ...updated, fullName: updated.fullName || updated.name };
    updateSession(next);
    return next;
  }
  return updated;
}
