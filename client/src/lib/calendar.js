// Helpers for the calendar page: pure functions over hackathon records.

const pad = (n) => String(n).padStart(2, "0");
export const ymd = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`; // m is 0-based

export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Six weeks of days covering the month, starting on Sunday.
export function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay());
  const days = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    days.push({ date: ymd(d.getFullYear(), d.getMonth(), d.getDate()), inMonth: d.getMonth() === month, day: d.getDate() });
  }
  const weeks = [];
  for (let i = 0; i < 42; i += 7) weeks.push(days.slice(i, i + 7));
  return weeks;
}

// Everything happening on one day: events running that day, submission deadlines, milestones.
export function eventsOnDay(hackathons, date) {
  const out = [];
  for (const h of hackathons) {
    if (h.startDate && h.endDate && h.startDate <= date && date <= h.endDate) {
      out.push({ kind: "event", hackathon: h, first: h.startDate === date, last: h.endDate === date });
    }
    if (h.submissionDeadline === date) out.push({ kind: "deadline", hackathon: h, label: "Submission deadline" });
    (h.timeline || []).forEach((t) => {
      if (t?.date && String(t.date).slice(0, 10) === date) {
        out.push({ kind: "milestone", hackathon: h, label: t.label || "Milestone", time: String(t.date).slice(11, 16) });
      }
    });
  }
  return out;
}

// A stable colour per category.
const PALETTE = [
  { bg: "#dbeafe", fg: "#1e3a8a", bar: "#3b82f6" },
  { bg: "#dcfce7", fg: "#166534", bar: "#22c55e" },
  { bg: "#fef3c7", fg: "#92400e", bar: "#f59e0b" },
  { bg: "#fce7f3", fg: "#9d174d", bar: "#ec4899" },
  { bg: "#ede9fe", fg: "#5b21b6", bar: "#8b5cf6" },
  { bg: "#ccfbf1", fg: "#115e59", bar: "#14b8a6" },
  { bg: "#fee2e2", fg: "#991b1b", bar: "#ef4444" },
];
export function categoryColor(category) {
  let h = 0;
  for (const ch of String(category || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
