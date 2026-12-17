// Tiny fetch wrapper. All requests go through the Vite dev proxy or
// same-origin in production. Returns parsed JSON or throws on error.
const BASE = (import.meta.env && import.meta.env.VITE_API_URL) || "";
const SESSION_KEY = "smarthack_session";

// Reads the JWT saved at login (see lib/auth.js) so protected routes
// (e.g. creating/editing hackathons, publishing announcements) work.
function authToken() {
  try {
    const session = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    return session?.token || null;
  } catch {
    return null;
  }
}

async function request(method, path, body) {
  const token = authToken();
  const res = await fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* ignore */ }
  if (!res.ok) {
    // The saved login token was rejected (older than 7 days, or issued under a different server secret).
    // Drop the dead session and send the user to log in again instead of failing mysteriously.
    if (res.status === 401 && token) {
      try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
      const err = new Error("Your session has expired. Please log in again.");
      err.status = 401;
      err.sessionExpired = true;
      if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
        setTimeout(() => window.location.assign("/login"), 1800);
      }
      throw err;
    }
    const msg = (data && (data.error || data.message)) || `Request failed (${res.status})`;
    const err = new Error(msg);
    if (data && Array.isArray(data.errors)) err.errors = data.errors;
    if (data && data.code) err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

// Downloads a protected file (PDF certificate, mentor file) and saves it in the browser.
async function download(path, fallbackName = "download") {
  const token = authToken();
  const res = await fetch(BASE + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try { const d = await res.json(); msg = d.error || msg; } catch { /* not JSON */ }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const cd = res.headers.get("Content-Disposition") || "";
  const name = (cd.match(/filename="([^"]+)"/) || [])[1] || fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

export const api = {
  download,
  get: (p) => request("GET", p),
  post: (p, b) => request("POST", p, b),
  put: (p, b) => request("PUT", p, b),
  patch: (p, b) => request("PATCH", p, b),
  del: (p, b) => request("DELETE", p, b),
};
