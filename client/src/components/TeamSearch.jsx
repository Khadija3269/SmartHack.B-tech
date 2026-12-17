import { Link, useNavigate } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { currentUser } from "@/lib/auth";
import {
  cache, manageableHackathons, refreshHackathons, refreshRegistrations, refreshSubmissions,
  refreshTeams, refreshUsers, searchTeams, teamLimits,
} from "@/lib/store";
import { StatusBadge } from "@/components/StatusBadge";
import { teamSizeProblem } from "@/lib/validation";

const nameOf = (email) => {
  const u = cache.users.find((x) => (x.email || "").toLowerCase() === (email || "").toLowerCase());
  return u?.fullName || u?.name || email;
};

// Member 1 — Team Search: admins (and organizers, within their categories) find teams by name
// across every hackathon, and see members, size rules and project status at a glance.
function TeamSearchPage() {
  const navigate = useNavigate();
  const me = currentUser();
  const isAdminUser = me?.role === "admin";
  const [q, setQ] = useState("");
  const [hackathonId, setHackathonId] = useState("");
  const [phase, setPhase] = useState("all");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!me) { navigate("/login"); return; }
    if (!["admin", "organizer"].includes(me.role)) { navigate("/"); return; }
    Promise.all([refreshHackathons(), refreshTeams(), refreshUsers(), refreshSubmissions(), refreshRegistrations()]).finally(() => setReady(true));
  }, []);

  const results = useMemo(() => (ready ? searchTeams(q, { hackathonId, status: phase }) : []), [ready, q, hackathonId, phase]);
  const hackathons = ready ? manageableHackathons().filter((h) => h.archivedReason !== "deleted").sort((a, b) => a.title.localeCompare(b.title)) : [];

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="dashboard" />
      <header className="bg-[#a8c5e8] px-6 py-4 flex items-center justify-between">
        <h1 className="text-[#1f3a68] text-xl font-bold">Search Teams</h1>
        <Link to={isAdminUser ? "/admin-dashboard" : "/organizer-dashboard"} className="text-[#1f3a68] text-2xl">←</Link>
      </header>
      <main className="max-w-4xl mx-auto p-8">
        <div className="flex flex-wrap gap-3 items-end mb-6">
          <label className="flex-1 min-w-[220px] text-sm font-semibold text-[#1f3a68]">Team name
            <input type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type part of a team name…"
              className="mt-1 w-full border border-[#5B8FCF] rounded-md px-3 py-2 font-normal" aria-label="Team name" />
          </label>
          <label className="text-sm font-semibold text-[#1f3a68]">Hackathon
            <select value={hackathonId} onChange={(e) => setHackathonId(e.target.value)} className="mt-1 block border border-[#5B8FCF] rounded-md px-3 py-2 font-normal">
              <option value="">All hackathons</option>
              {hackathons.map((h) => <option key={h.id} value={h.id}>{h.title}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold text-[#1f3a68]">Status
            <select value={phase} onChange={(e) => setPhase(e.target.value)} className="mt-1 block border border-[#5B8FCF] rounded-md px-3 py-2 font-normal">
              <option value="all">Any</option>
              <option value="Upcoming">Upcoming</option>
              <option value="Ongoing">Ongoing</option>
              <option value="Ended">Ended</option>
            </select>
          </label>
        </div>

        {!ready && <p className="text-gray-500 text-center py-10">Loading teams…</p>}
        {ready && (
          <p className="text-sm text-gray-600 mb-3" role="status">
            {results.length} team{results.length === 1 ? "" : "s"} found{q.trim() ? ` for “${q.trim()}”` : ""}.
          </p>
        )}
        <ul className="space-y-3">
          {results.map(({ team, hackathon, submission }) => {
            const limits = hackathon ? teamLimits(hackathon.id) : { min: 1, max: 10 };
            const sizeIssue = teamSizeProblem(team.members.length, limits);
            return (
              <li key={team.id} className="bg-[#cfe0f3] rounded-xl p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-bold text-[#1f3a68] text-lg">{team.name}</h2>
                  <span className={`text-xs font-semibold rounded-full px-2 py-0.5 ${team.isOpen ? "bg-green-100 text-green-800" : "bg-gray-200 text-gray-700"}`}>
                    {team.isOpen ? "Open to join" : "Closed"}
                  </span>
                  {hackathon && <StatusBadge hackathon={hackathon} />}
                </div>
                <p className="text-sm mt-1">
                  🏆 {hackathon ? <Link to={`/hackathon-details/${hackathon.id}`} className="underline font-semibold">{hackathon.title}</Link> : "Unknown hackathon"}
                  {hackathon && <span className="text-gray-600"> · {hackathon.startDate} → {hackathon.endDate}</span>}
                </p>
                <p className="text-sm mt-1">
                  👥 {team.members.length}/{limits.max} members:{" "}
                  {team.members.map((m) => `${nameOf(m)}${m === team.leaderEmail ? " (leader)" : ""}`).join(", ")}
                </p>
                {sizeIssue && <p className="text-xs text-amber-700 mt-1">⚠️ {sizeIssue}</p>}
                <p className="text-sm mt-1">
                  📄 {submission
                    ? <>Project “{submission.projectTitle}” — <strong>{submission.status}</strong></>
                    : <span className="italic text-gray-600">No project submitted yet</span>}
                </p>
              </li>
            );
          })}
        </ul>
        {ready && results.length === 0 && (
          <p className="text-center text-gray-500 py-8">No teams match. Try fewer letters or another hackathon.</p>
        )}
      </main>
    </div>
  );
}

export default TeamSearchPage;
