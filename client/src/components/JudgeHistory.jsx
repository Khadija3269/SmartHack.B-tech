import { Link, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { currentUser } from "@/lib/auth";
import { judgeHistory, searchJudges } from "@/lib/store";

const when = (t) => (t ? new Date(t).toLocaleDateString() : "—");
const PHASE_CLS = { Upcoming: "text-blue-700", Ongoing: "text-green-700", Ended: "text-gray-600" };
const REQUEST_LABEL = {
  accepted: <span className="text-green-700 font-semibold">✓ Accepted</span>,
  pending: <span className="text-amber-700 font-semibold">⏳ Pending</span>,
  declined: <span className="text-red-700 font-semibold">✗ Declined</span>,
};

// Member 2 — Judge History: admins search judges (name, email, organization, category or
// specialization) and open a judge's judging requests, evaluations and certificates.
function JudgeHistoryPage() {
  const navigate = useNavigate();
  const me = currentUser();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [history, setHistory] = useState(null);

  useEffect(() => {
    if (!me) { navigate("/login"); return; }
    if (me.role !== "admin") { navigate("/"); return; }
  }, []);
  // Search as you type (debounced).
  useEffect(() => {
    const t = setTimeout(() => {
      searchJudges(q).then((r) => { setRows(r); setError(""); }).catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const open = async (j) => {
    setSelected(j); setHistory(null);
    try { setHistory(await judgeHistory(j.email)); } catch (e) { setError(e.message); }
  };

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="dashboard" />
      <header className="bg-[#a8c5e8] px-6 py-4 flex items-center justify-between">
        <h1 className="text-[#1f3a68] text-xl font-bold">Judge History</h1>
        <Link to="/admin-dashboard" className="text-[#1f3a68] text-2xl" aria-label="Back">←</Link>
      </header>
      <main className="max-w-5xl mx-auto p-6 grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-6">
        <section>
          <label className="block text-sm font-semibold text-[#1f3a68] mb-1" htmlFor="judge-q">Search judges</label>
          <input id="judge-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email, organization, category or specialization"
            className="w-full border border-[#5B8FCF] rounded-md px-3 py-2 mb-3" />
          {error && <p role="alert" className="text-sm text-red-600 mb-2">{error}</p>}
          {rows === null && <p className="text-gray-500 text-sm">Loading…</p>}
          {rows && rows.length === 0 && <p className="text-gray-500 text-sm">No judges match.</p>}
          <ul className="space-y-2">
            {(rows || []).map((j) => (
              <li key={j.email}>
                <button onClick={() => open(j)} className={`w-full text-left rounded-lg border px-3 py-2 ${selected?.email === j.email ? "border-[#1f3a68] bg-[#eef4fb]" : "hover:bg-gray-50"}`}>
                  <span className="font-semibold text-[#1f3a68]">{j.fullName}</span>
                  {j.status !== "Active" && <span className="ml-1 text-xs text-amber-700">({j.status})</span>}
                  <span className="block text-xs text-gray-600">{j.email}{j.organization ? ` · ${j.organization}` : ""}</span>
                  <span className="block text-xs text-gray-600">{(j.categories || []).join(", ") || "No category yet"}{(j.specializations || []).length ? ` · ${j.specializations.join(", ")}` : ""}</span>
                  <span className="block text-xs mt-1">
                    {j.hackathonsCount} hackathon{j.hackathonsCount === 1 ? "" : "s"} · {j.evaluationsCount} evaluation{j.evaluationsCount === 1 ? "" : "s"}
                    {j.averageScore != null && <> · avg {j.averageScore} pts</>}
                    {j.pendingRequests > 0 && <> · {j.pendingRequests} pending</>}
                    {j.declinedRequests > 0 && <> · {j.declinedRequests} declined</>}
                    {" "}· last active {when(j.lastActive)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section>
          {!selected && <p className="text-gray-500 text-center py-16">Select a judge to see their history.</p>}
          {selected && !history && !error && <p className="text-gray-500 text-center py-16">Loading history…</p>}
          {history && (
            <div>
              <h2 className="text-lg font-bold text-[#1f3a68]">{history.judge.fullName}</h2>
              <p className="text-sm text-gray-600 mb-1">{history.judge.email}{history.judge.organization ? ` · ${history.judge.organization}` : ""} · joined {when(history.judge.createdAt)}</p>
              {history.judge.bio && <p className="text-sm mb-1">{history.judge.bio}</p>}
              <p className="text-sm mb-4">⚖️ {history.evaluations} project{history.evaluations === 1 ? "" : "s"} evaluated · 🎓 {history.certificates} judge certificate{history.certificates === 1 ? "" : "s"}</p>

              <h3 className="font-semibold text-[#1f3a68] mb-2">Hackathons ({history.hackathons.length})</h3>
              {history.hackathons.length === 0 ? <p className="text-sm text-gray-500 mb-4">No judging activity yet.</p> : (
                <div className="overflow-x-auto mb-6">
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-xs text-gray-500"><th className="py-1">Hackathon</th><th>Status</th><th>Request</th><th className="text-right">Evaluated</th><th className="text-right">Avg score</th></tr></thead>
                    <tbody>
                      {history.hackathons.map((h) => (
                        <tr key={h.id} className="border-t align-top">
                          <td className="py-1.5">
                            <Link to={`/hackathon-details/${h.id}`} className="font-semibold hover:underline">{h.title}</Link>
                            <span className="block text-xs text-gray-500">{h.startDate} → {h.endDate}{h.certificate ? " · 🎓" : ""}</span>
                            {h.request === "declined" && h.declineReason && <span className="block text-xs text-red-700">“{h.declineReason}”</span>}
                          </td>
                          <td className={PHASE_CLS[h.status]}>{h.closed ? "Closed" : h.status}</td>
                          <td>{h.request ? REQUEST_LABEL[h.request] : <span className="text-gray-400">—</span>}</td>
                          <td className="text-right">{h.evaluated}/{h.submissions}</td>
                          <td className="text-right">{h.averageScore ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <h3 className="font-semibold text-[#1f3a68] mb-2">Recent activity</h3>
              {history.recent.length === 0 ? <p className="text-sm text-gray-500">Nothing yet.</p> : (
                <ul className="space-y-2 text-sm">
                  {history.recent.map((a, i) => (
                    <li key={i} className="border-l-4 border-[#5B8FCF] pl-3">
                      <span className="text-xs text-gray-500">{when(a.at)} · {a.hackathon}</span>
                      <span className="block font-semibold">{a.kind}</span>
                      {a.text && <span className="block text-gray-700 line-clamp-2">{a.text}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export default JudgeHistoryPage;
