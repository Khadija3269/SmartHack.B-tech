import { Link, useNavigate } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { currentUser } from "@/lib/auth";
import {
  assignMentor, cache, isArchived, mentorAssignmentOverview, refreshHackathons, refreshMentorAssignments, refreshQuestions, refreshUsers,
} from "@/lib/store";
import { StatusBadge } from "@/components/StatusBadge";

// Member 2 — Mentor Assignments: every hackathon's mentor, whether the mentor's categories fit,
// and how the participants' Q&A is going. Admins and organizers can assign or change the mentor
// here (only mentors in one of the hackathon's categories are offered). Also lists idle mentors.
function MentorAssignmentsPage() {
  const navigate = useNavigate();
  const me = currentUser();
  const isAdminUser = me?.role === "admin";
  const [ready, setReady] = useState(false);
  const [tick, setTick] = useState(0);
  const [phase, setPhase] = useState("active");
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [flash, setFlash] = useState({ text: "", ok: true });
  const [choice, setChoice] = useState({}); // hackathonId → mentor email picked in the dropdown
  const [busy, setBusy] = useState("");

  const load = () => Promise.all([refreshHackathons(), refreshMentorAssignments(), refreshUsers(), refreshQuestions()])
    .finally(() => { setReady(true); setTick((t) => t + 1); });
  useEffect(() => {
    if (!me) { navigate("/login"); return; }
    if (!["admin", "organizer"].includes(me.role)) { navigate("/"); return; }
    load();
  }, []);

  const rows = useMemo(() => (ready ? mentorAssignmentOverview() : []), [ready, tick]);
  const needsAttention = (r) => !r.mentor || r.mismatched || r.inactive || r.unanswered > 0;
  const shown = rows
    .filter((r) => phase === "all" || (phase === "active" ? r.phase !== "Ended" : r.phase === "Ended"))
    .filter((r) => !onlyProblems || needsAttention(r));
  const assigned = new Set(cache.mentorAssignments.map((a) => (a.mentorEmail || "").toLowerCase()));
  const idleMentors = cache.users.filter((u) => u.role === "mentor" && (u.status || "Active") === "Active" && !assigned.has(u.email.toLowerCase()));
  const totals = {
    noMentor: rows.filter((r) => r.phase !== "Ended" && !r.mentor).length,
    unanswered: rows.reduce((s, r) => s + r.unanswered, 0),
    problems: rows.filter((r) => r.mismatched || r.inactive).length,
  };

  const save = async (r, email) => {
    const h = r.hackathon;
    if (!email && !window.confirm(`Remove ${r.mentor?.name || "the mentor"} from "${h.title}"?`)) return;
    setBusy(h.id);
    try {
      await assignMentor(h.id, email);
      const name = email ? (cache.users.find((u) => u.email.toLowerCase() === email)?.fullName || email) : "";
      setFlash({ text: email ? `${name} is now the mentor of "${h.title}". They've been notified.` : `"${h.title}" no longer has a mentor.`, ok: true });
      setChoice((c) => ({ ...c, [h.id]: "" }));
    } catch (e) { setFlash({ text: e.message, ok: false }); }
    setBusy("");
    load();
  };

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="dashboard" />
      <header className="bg-[#a8c5e8] px-6 py-4 flex items-center justify-between">
        <h1 className="text-[#1f3a68] text-xl font-bold">Mentor Assignments</h1>
        <Link to={isAdminUser ? "/admin-dashboard" : "/organizer-dashboard"} className="text-[#1f3a68] text-2xl" aria-label="Back">←</Link>
      </header>
      <main className="max-w-5xl mx-auto p-6">
        {!ready && <p className="text-gray-500 text-center py-10">Loading…</p>}
        {ready && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5 text-center">
              {[["Hackathons", rows.length], ["Active without a mentor", totals.noMentor], ["Questions not yet answered", totals.unanswered], ["Mentor outside category / inactive", totals.problems]].map(([l, v]) => (
                <div key={l} className="bg-[#5B8FCF] text-white rounded-lg py-4">
                  <div className="text-2xl font-bold">{v}</div>
                  <div className="text-xs font-semibold px-2">{l}</div>
                </div>
              ))}
            </div>
            {flash.text && (
              <p role="status" className={`mb-4 rounded border px-3 py-2 text-sm ${flash.ok ? "border-green-300 bg-green-50 text-green-800" : "border-red-300 bg-red-50 text-red-800"}`}>{flash.text}</p>
            )}
            <div className="flex flex-wrap items-center gap-3 mb-4 text-sm">
              <div className="inline-flex rounded-md overflow-hidden border border-[#5B8FCF]">
                {[["active", "Upcoming & ongoing"], ["ended", "Ended"], ["all", "All"]].map(([k, l]) => (
                  <button key={k} onClick={() => setPhase(k)} className={`px-3 py-1.5 font-semibold ${phase === k ? "bg-[#5B8FCF] text-white" : "bg-white text-[#1f3a68]"}`}>{l}</button>
                ))}
              </div>
              <label className="flex items-center gap-2"><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> Only show hackathons that need attention</label>
              {isAdminUser && <Link to="/mentor-history" className="ml-auto underline font-semibold text-[#1f3a68]">Mentor history →</Link>}
            </div>

            <div className="space-y-3">
              {shown.map((r) => {
                const h = r.hackathon;
                const locked = isArchived(h) || !!h.closed;
                const options = r.eligible.filter((u) => u.email.toLowerCase() !== (r.mentor?.email || "").toLowerCase());
                return (
                  <div key={h.id} className="rounded-xl border bg-white shadow-sm p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-bold text-[#1f3a68]">{h.title}</h2>
                        <StatusBadge hackathon={h} />
                        <span className="text-xs text-gray-600">{h.startDate} → {h.endDate}</span>
                      </div>
                      <div className="text-xs text-gray-600">
                        {r.questions} question{r.questions === 1 ? "" : "s"}
                        {r.questions > 0 && <> · {r.unanswered} unanswered</>}
                      </div>
                    </div>

                    {r.mentor ? (
                      <table className="w-full text-sm mt-3">
                        <thead><tr className="text-left text-xs text-gray-500"><th className="py-1">Mentor</th><th>Categories</th><th>Fit</th><th className="text-right">Answers given</th></tr></thead>
                        <tbody>
                          <tr className="border-t">
                            <td className="py-1.5">{r.mentor.name}{r.mentor.status !== "Active" && <span className="ml-1 text-xs text-red-600">({r.mentor.status})</span>}</td>
                            <td className="text-gray-600">{r.mentor.categories.join(", ") || <em>none</em>}</td>
                            <td>{r.mentor.matches.length ? <span className="text-green-700 font-semibold">✓ {r.mentor.matches.join(", ")}</span> : <span className="text-amber-700" title="Assigned before category rules, or the mentor's categories changed">✗ outside category</span>}</td>
                            <td className="text-right">{r.answeredByMentor}</td>
                          </tr>
                        </tbody>
                      </table>
                    ) : (
                      <p className="mt-3 text-sm text-red-700 font-semibold">⚠️ No mentor assigned yet.</p>
                    )}
                    {r.unanswered > 0 && (
                      <p className="mt-2 text-xs text-amber-800">⏳ {r.unanswered} participant question{r.unanswered === 1 ? " is" : "s are"} waiting for an answer.</p>
                    )}

                    {!locked && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                        <label className="sr-only" htmlFor={`mentor-${h.id}`}>Mentor for {h.title}</label>
                        <select id={`mentor-${h.id}`} value={choice[h.id] || ""} onChange={(e) => setChoice((c) => ({ ...c, [h.id]: e.target.value }))}
                          className="border border-[#5B8FCF] rounded-md px-2 py-1.5 min-w-[14rem]" disabled={!options.length || busy === h.id}>
                          <option value="">{options.length ? (r.mentor ? "Change mentor to…" : "Choose a mentor…") : "No other active mentor in this category"}</option>
                          {options.map((u) => (
                            <option key={u.email} value={u.email.toLowerCase()}>{u.fullName} — {(u.categories || []).join(", ")}</option>
                          ))}
                        </select>
                        <button onClick={() => save(r, choice[h.id])} disabled={!choice[h.id] || busy === h.id}
                          className="px-3 py-1.5 rounded bg-[#1f3a68] text-white text-xs font-semibold disabled:opacity-40">
                          {busy === h.id ? "Saving…" : r.mentor ? "Change mentor" : "Assign mentor"}
                        </button>
                        {r.mentor && (
                          <button onClick={() => save(r, "")} disabled={busy === h.id} className="px-3 py-1.5 rounded border border-red-300 text-red-700 text-xs font-semibold">Remove</button>
                        )}
                      </div>
                    )}
                    {locked && <p className="mt-2 text-xs text-gray-500">This hackathon is {h.closed ? "closed" : "archived or has ended"}, so its mentor can't be changed.</p>}
                  </div>
                );
              })}
              {shown.length === 0 && <p className="text-center text-gray-500 py-8">Nothing to show for these filters.</p>}
            </div>

            <div className="mt-8 rounded-xl border p-4">
              <h2 className="font-bold text-[#1f3a68] mb-2">Mentors with no assignment ({idleMentors.length})</h2>
              {idleMentors.length === 0 ? <p className="text-sm text-gray-600">Every active mentor is assigned to at least one hackathon.</p> : (
                <ul className="text-sm grid sm:grid-cols-2 gap-1">
                  {idleMentors.map((u) => <li key={u.email}>{u.fullName} <span className="text-gray-500">— {(u.categories || []).join(", ") || "⚠️ no category yet"}</span></li>)}
                </ul>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default MentorAssignmentsPage;
