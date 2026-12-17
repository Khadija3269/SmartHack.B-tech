import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { SidebarProfile } from "@/components/SidebarProfile";
import {
  stats, refreshHackathons, refreshSubmissions, refreshUsers, usersSummary, hackathonSummary,
  refreshAssignments, refreshMentorAssignments, refreshRegistrations, refreshTeams, closingDateOf,
} from "@/lib/store";
import { StatusBadge } from "@/components/StatusBadge";
import { CloseHackathonButton } from "@/components/CloseHackathonButton";

function AdminDashboard() {
  const [s, setS] = useState({ hackCount: 0, partCount: 0, subCount: 0, userCount: 0 });
  const [sum, setSum] = useState(null);
  const [hs, setHs] = useState(null);
  const load = () => {
    Promise.all([refreshHackathons(), refreshSubmissions(), refreshUsers(), refreshAssignments(), refreshMentorAssignments(), refreshRegistrations(), refreshTeams()])
      .finally(() => { setS(stats()); setSum(usersSummary()); setHs(hackathonSummary()); });
  };
  useEffect(() => { load(); }, []);

  const tiles = [
    { value: s.hackCount, label: "Total Hackathons" },
    { value: s.partCount, label: "Total Participants" },
    { value: s.subCount, label: "Submissions" },
    { value: s.userCount, label: "Total Users" },
  ];

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <SiteHeader active="dashboard" />
      <div className="flex flex-1">
        <SidebarProfile />
        <div className="flex-1 flex flex-col">
          <section className="bg-[#5B8FCF] py-6 text-center">
            <h1 className="text-2xl font-bold text-white">Admin Dashboard</h1>
          </section>

          <main className="max-w-5xl mx-auto p-8 w-full">
        <div className="grid grid-cols-2 md:grid-cols-4 bg-[#5B8FCF] rounded-xl overflow-hidden mb-8">
          {tiles.map((t, i) => (<div key={t.label} className={`text-center text-white py-7 ${i < tiles.length - 1 ? "md:border-r border-white/40" : ""}`}>
              <div className="text-3xl font-bold">{t.value}</div>
              <div className="text-sm font-semibold mt-1">{t.label}</div>
            </div>))}
        </div>


        {/* Member 1 — Hackathon summary; Member 3 — hackathons that reached their closing date */}
        {hs && (
          <div className="mb-8 rounded-xl border bg-white shadow-sm p-4" data-testid="hackathon-summary">
            <div className="flex items-center justify-between mb-3">
              <span className="font-bold text-[#1f3a68]">Hackathon summary</span>
              <Link to="/manage-hackathons" className="text-sm font-semibold text-[#5B8FCF] underline">Manage →</Link>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4 text-center">
              {[["Upcoming", hs.upcoming.length, "bg-blue-50 text-blue-800"], ["Ongoing", hs.ongoing.length, "bg-green-50 text-green-800"],
                ["Ended", hs.ended.length, "bg-gray-50 text-gray-700"], ["Closed", hs.closed, "bg-purple-50 text-purple-800"]].map(([label, n, cls]) => (
                <div key={label} className={`rounded-lg py-3 ${cls}`}>
                  <div className="text-2xl font-bold">{n}</div>
                  <div className="text-xs font-semibold">{label}</div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 text-xs mb-3">
              <span className="bg-[#cfe0f3] text-[#1f3a68] rounded-full px-3 py-1 font-semibold">{hs.registrations} registrations</span>
              <span className="bg-[#cfe0f3] text-[#1f3a68] rounded-full px-3 py-1 font-semibold">{hs.teams} teams</span>
              <span className="bg-[#cfe0f3] text-[#1f3a68] rounded-full px-3 py-1 font-semibold">{hs.submissions} submissions ({hs.judged} judged)</span>
              {hs.byCategory.map((c) => (
                <span key={c.category} className="bg-white border text-gray-700 rounded-full px-3 py-1">{c.category}: {c.count}</span>
              ))}
            </div>

            {hs.readyToClose.length > 0 && (
              <div className="rounded-lg border border-purple-300 bg-purple-50 p-3 mb-3" role="alert">
                <p className="font-semibold text-purple-900 mb-2">⏰ {hs.readyToClose.length} hackathon{hs.readyToClose.length === 1 ? " has" : "s have"} reached the closing date</p>
                <ul className="space-y-2">
                  {hs.readyToClose.map((h) => (
                    <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 bg-white rounded px-3 py-2 text-sm">
                      <span><strong>{h.title}</strong> <span className="text-gray-600">· ended {h.endDate} · closing date {closingDateOf(h)}</span></span>
                      <CloseHackathonButton hackathon={h} className="px-3 py-1 text-sm" onClosed={load} />
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(hs.withoutJudges.length > 0 || hs.withoutMentor.length > 0) && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2 mb-3">
                {hs.withoutJudges.length > 0 && <>⚖️ No judges yet: {hs.withoutJudges.map((h) => h.title).join(", ")}. </>}
                {hs.withoutMentor.length > 0 && <>🧭 No mentor yet: {hs.withoutMentor.map((h) => h.title).join(", ")}.</>}{" "}
                <Link to="/judge-assignments" className="underline font-semibold">Review assignments</Link>
              </p>
            )}

            {[...hs.ongoing, ...hs.upcoming].length > 0 && (
              <ul className="divide-y text-sm">
                {[...hs.ongoing, ...hs.upcoming].slice(0, 5).map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <Link to={`/hackathon-details/${h.id}`} className="font-semibold text-[#1f3a68] hover:underline">{h.title}</Link>
                    <span className="flex items-center gap-2 text-gray-600 text-xs">{h.startDate} → {h.endDate} <StatusBadge hackathon={h} /></span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {sum && (
          <div className="mb-8 rounded-xl border bg-white shadow-sm p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="font-bold text-[#1f3a68]">Users at a glance</span>
              <Link to="/users-summary" className="text-sm font-semibold text-[#5B8FCF] underline">Full summary →</Link>
            </div>
            <div className="flex flex-wrap gap-2 text-sm">
              {sum.byRole.map((r) => (
                <span key={r.role} className="bg-[#cfe0f3] text-[#1f3a68] rounded-full px-3 py-1 font-semibold capitalize">{r.role}s: {r.total}</span>
              ))}
              {sum.byStatus.Pending > 0 && (
                <Link to="/manage-users" className="bg-amber-100 text-amber-800 border border-amber-300 rounded-full px-3 py-1 font-semibold">
                  ⏳ {sum.byStatus.Pending} pending approval
                </Link>
              )}
            </div>
          </div>
        )}

        <div className="rounded-xl border bg-white shadow-sm divide-y">
          <Link to="/manage-users" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>👤</span> Manage Users</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/users-summary" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>📋</span> Users Summary</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/manage-categories" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>🏷️</span> Manage Categories</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/manage-hackathons" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>🏆</span> Manage Hackathons</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/create-hackathon" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>＋</span> Create Hackathon</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/team-search" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>🔎</span> Search Teams</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/judges-mentors" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>🏷️</span> Judges &amp; Mentors by Category</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/judge-assignments" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>⚖️</span> Judge Assignments</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/mentor-history" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>🧭</span> Mentor History</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/judge-history" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>📜</span> Judge History</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/mentor-assignments" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>🧑‍🏫</span> Mentor Assignments</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/certificates" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>🎓</span> Certificates</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/view-submissions" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>📄</span> View Submissions</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/reports" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>📊</span> Reports (view &amp; print)</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/archive" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>🗄️</span> Archived Hackathons</span>
            <span className="text-gray-400">›</span>
          </Link>
          <Link to="/scoring-config" className="flex items-center justify-between p-5 hover:bg-gray-50">
            <span className="flex items-center gap-3 font-semibold"><span>⭐</span> Customized Scoring</span>
            <span className="text-gray-400">›</span>
          </Link>
        </div>
          </main>
        </div>
      </div>
    </div>
  );
}


export default AdminDashboard;
