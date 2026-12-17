import { STATUS_STYLES, statusOf } from "@/lib/store";

// Member 1 — Hackathon Status: Upcoming / Ongoing / Ended (plus "Closed" once an admin has
// closed it and certificates were issued).
export function StatusBadge({ hackathon, className = "" }) {
  if (!hackathon) return null;
  const phase = statusOf(hackathon);
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <span className={`border text-xs font-semibold rounded-full px-2.5 py-0.5 ${STATUS_STYLES[phase]}`} data-testid="status-badge">
        <span aria-hidden="true">{phase === "Upcoming" ? "⏳" : phase === "Ongoing" ? "🟢" : "🏁"}</span> <span>{phase}</span>
      </span>
      {hackathon.closed && (
        <span className={`border text-xs font-semibold rounded-full px-2.5 py-0.5 ${STATUS_STYLES.Closed}`}><span aria-hidden="true">🔒</span> <span>Closed</span></span>
      )}
    </span>
  );
}
