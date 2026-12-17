import { Link, useNavigate } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { currentUser } from "@/lib/auth";
import {
  autoAssignJudges, cache, isAcceptedJudge, judgeAssignmentOverview, refreshAssignments, refreshEvaluations, refreshHackathons,
  refreshSubmissions, refreshUsers,
} from "@/lib/store";
import { StatusBadge } from "@/components/StatusBadge";

const pct = (v) => `${Math.round((v || 0) * 100)}%`;

// Member 2 — Judge Assignment Monitoring: every hackathon's judges, whether their specialization
// fits, and how far each judge has got. Also lists judges with no assignment.
function JudgeAssignmentsPage() {
  const navigate = useNavigate();
  const me = currentUser();
  const isAdminUser = me?.role === "admin";
  const [ready, setReady] = useState(false);
  const [tick, setTick] = useState(0);
  const [phase, setPhase] = useState("active");
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [flash, setFlash] = useState("");

  const load = () => Promise.all([refreshHackathons(), refreshAssignments(), refreshUsers(), refreshSubmissions(), refreshEvaluations()])
    .finally(() => { setReady(true); setTick((t) => t + 1); });
  useEffect(() => {
    if (!me) { navigate("/login"); return; }
    if (!["admin", "organizer"].includes(me.role)) { navigate("/"); return; }
    load();
  }, []);

  const rows = useMemo(() => (ready ? judgeAssignmentOverview() : []), [ready, tick]);
  const shown = rows
    .filter((r) => phase === "all" || (phase === "active" ? r.phase !== "Ended" : r.phase === "Ended"))
    .filter((r) => !onlyProblems || !r.judges.length || r.mismatched > 0 || r.unjudged > 0 || r.pending.length || r.declined.length);
  const assigned = new Set(cache.assignments.filter(isAcceptedJudge).map((a) => (a.judgeEmail || "").toLowerCase()));
  const idleJudges = cache.users.filter((u) => u.role === "judge" && (u.status || "Active") === "Active" && !assigned.has(u.email.toLowerCase()));
  const totals = {
    noJudges: rows.filter((r) => r.phase !== "Ended" && !r.judges.length).length,
    mismatched: rows.reduce((s, r) => s + r.mismatched, 0),
    pending: rows.reduce((s, r) => s + r.pending.length, 0),
    unjudged: rows.reduce((s, r) => s + r.unjudged, 0),
  };

  const auto = async (h) => {
    try {
      const out = await autoAssignJudges(h.id, 3);
      setFlash(`${h.title}: ${out.message}`);
    } catch (e) { setFlash(e.message); }
    load();
  };

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="dashboard" />
      <header className="bg-[#a8c5e8] px-6 py-4 flex items-center justify-between">
        <h1 className="text-[#1f3a68] text-xl font-bold">Judge Assignments</h1>
        <Link to={isAdminUser ? "/admin-dashboard" : "/organizer-dashboard"} className="text-[#1f3a68] text-2xl" aria-label="Back">←</Link>
      </header>
      <main className="max-w-5xl mx-auto p-6">
        {!ready && <p className="text-gray-500 text-center py-10">Loading…</p>}
        {ready && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5 text-center">
              {[["Hackathons", rows.length], ["Active without judges", totals.noJudges], ["Requests awaiting an answer", totals.pending], ["Projects not yet judged", totals.unjudged]].map(([l, v]) => (
                <div key={l} className="bg-[#5B8FCF] text-white rounded-lg py-4">
                  <div className="text-2xl font-bold">{v}</div>
                  <div className="text-xs font-semibold px-2">{l}</div>
                </div>
              ))}
            </div>
            {flash && <p role="status" className="mb-4 rounded border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-800">{flash}</p>}
            <div className="flex flex-wrap items-center gap-3 mb-4 text-sm">
              <div className="inline-flex rounded-md overflow-hidden border border-[#5B8FCF]">
                {[["active", "Upcoming & ongoing"], ["ended", "Ended"], ["all", "All"]].map(([k, l]) => (
                  <button key={k} onClick={() => setPhase(k)} className={`px-3 py-1.5 font-semibold ${phase === k ? "bg-[#5B8FCF] text-white" : "bg-white text-[#1f3a68]"}`}>{l}</button>
                ))}
              </div>
              <label className="flex items-center gap-2"><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> Only show hackathons that need attention</label>
              <Link to="/manage-hackathons" className="ml-auto underline font-semibold text-[#1f3a68]">Assign judges in Manage Hackathons →</Link>
            </div>

            <div className="space-y-3">
              {shown.map((r) => (
                <div key={r.hackathon.id} className="rounded-xl border bg-white shadow-sm p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-bold text-[#1f3a68]">{r.hackathon.title}</h2>
                      <StatusBadge hackathon={r.hackathon} />
                      <span className="text-xs text-gray-600">{r.hackathon.startDate} → {r.hackathon.endDate}</span>
                    </div>
                    <div className="text-xs text-gray-600">
                      {r.submissions} submission{r.submissions === 1 ? "" : "s"}
                      {r.progress != null && <> · judging {pct(r.progress)} done</>}
                    </div>
                  </div>
                  {r.progress != null && (
                    <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden mt-2"><div className="h-full bg-green-500" style={{ width: pct(r.progress) }} /></div>
                  )}
                  {r.judges.length === 0 ? (
                    <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                      <span className="text-red-700 font-semibold">⚠️ No judge has accepted yet.</span>
                      {r.phase !== "Ended" && !r.hackathon.archived && (
                        <button onClick={() => auto(r.hackathon)} className="px-3 py-1 rounded bg-[#1f3a68] text-white text-xs font-semibold">⚡ Send requests to judges in this category</button>
                      )}
                    </div>
                  ) : (
                    <table className="w-full text-sm mt-3">
                      <thead><tr className="text-left text-xs text-gray-500"><th className="py-1">Judge</th><th>Categories</th><th>Fit</th><th className="text-right">Evaluated</th></tr></thead>
                      <tbody>
                        {r.judges.map((j) => (
                          <tr key={j.email} className="border-t">
                            <td className="py-1.5">{j.name}{j.status !== "Active" && <span className="ml-1 text-xs text-red-600">({j.status})</span>}</td>
                            <td className="text-gray-600">{j.categories.join(", ") || <em>none</em>}</td>
                            <td>{j.matches.length ? <span className="text-green-700 font-semibold">✓ {j.matches.join(", ")}</span> : <span className="text-amber-700" title="Assigned before category rules, or the judge's categories changed">✗ outside category</span>}</td>
                            <td className="text-right">{j.done}/{j.total}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {r.pending.length > 0 && (
                    <p className="mt-2 text-xs text-amber-800">⏳ Waiting for an answer: {r.pending.map((p) => p.name).join(", ")}</p>
                  )}
                  {r.declined.length > 0 && (
                    <ul className="mt-2 text-xs text-red-800 space-y-0.5">
                      {r.declined.map((d) => <li key={d.id}>❌ <strong>{d.name}</strong> declined: “{d.reason}”</li>)}
                    </ul>
                  )}
                </div>
              ))}
              {shown.length === 0 && <p className="text-center text-gray-500 py-8">Nothing to show for these filters.</p>}
            </div>

            <div className="mt-8 rounded-xl border p-4">
              <h2 className="font-bold text-[#1f3a68] mb-2">Judges with no assignment ({idleJudges.length})</h2>
              {idleJudges.length === 0 ? <p className="text-sm text-gray-600">Every active judge is assigned to at least one hackathon.</p> : (
                <ul className="text-sm grid sm:grid-cols-2 gap-1">
                  {idleJudges.map((u) => <li key={u.email}>{u.fullName} <span className="text-gray-500">— {(u.categories || []).join(", ") || "⚠️ no category yet"}</span></li>)}
                </ul>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default JudgeAssignmentsPage;
