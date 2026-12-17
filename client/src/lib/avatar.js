// Profile pictures live in the browser (localStorage) under smarthack_avatar_<email>.
// Everything that reads or writes one goes through here, so the sidebar updates the moment
// Settings changes it — in this tab (custom event) and in other open tabs (storage event).
import { useEffect, useState } from "react";

const KEY = (email) => `smarthack_avatar_${(email || "").toLowerCase()}`;
const EVENT = "smarthack-avatar-changed";
// Older versions saved the key with the email exactly as typed, so fall back to that.
const legacyKey = (email) => `smarthack_avatar_${email}`;

const announce = (email) => {
  try { window.dispatchEvent(new CustomEvent(EVENT, { detail: { email: (email || "").toLowerCase() } })); } catch { /* ignore */ }
};

export function getAvatar(email) {
  if (!email) return null;
  try { return localStorage.getItem(KEY(email)) || localStorage.getItem(legacyKey(email)) || null; } catch { return null; }
}

// Returns false when the browser refuses to store it (e.g. storage full).
export function setAvatar(email, dataUrl) {
  try {
    localStorage.setItem(KEY(email), dataUrl);
    if (legacyKey(email) !== KEY(email)) localStorage.removeItem(legacyKey(email));
  } catch { return false; }
  announce(email);
  return true;
}

export function removeAvatar(email) {
  try {
    localStorage.removeItem(KEY(email));
    localStorage.removeItem(legacyKey(email));
  } catch { /* ignore */ }
  announce(email);
}

// When someone changes their email their picture should follow them.
export function moveAvatar(oldEmail, newEmail) {
  const data = getAvatar(oldEmail);
  if (!data) return;
  removeAvatar(oldEmail);
  setAvatar(newEmail, data);
}

// React hook: the current picture for this email, kept live.
export function useAvatar(email) {
  const [avatar, setState] = useState(() => getAvatar(email));
  useEffect(() => {
    setState(getAvatar(email));
    const refresh = (e) => {
      if (e.type === EVENT && e.detail?.email && e.detail.email !== (email || "").toLowerCase()) return;
      setState(getAvatar(email));
    };
    window.addEventListener(EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [email]);
  return avatar;
}
