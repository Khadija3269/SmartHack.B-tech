import { Link, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { currentUser } from "@/lib/auth";
import { mentorHistory, searchMentors } from "@/lib/store";

const when = (t) => (t ? new Date(t).toLocaleDateString() : "—");
const PHASE_CLS = { Upcoming: "text-blue-700", Ongoing: "text-green-700", Ended: "text-gray-600" };

// Member 2 — Mentor History: admins search mentors (name, email, organization or specialization)
// and open a mentor's previous activity and participation history.
function MentorHistoryPage() {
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
      searchMentors(q).then((r) => { setRows(r); setError(""); }).catch((e) => setError(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const open = async (m) => {
    setSelected(m); setHistory(null);
    try { setHistory(await mentorHistory(m.email)); } catch (e) { setError(e.message); }
  };

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="dashboard" />
      <header className="bg-[#a8c5e8] px-6 py-4 flex items-center justify-between">
        <h1 className="text-[#1f3a68] text-xl font-bold">Mentor History</h1>
        <Link to="/admin-dashboard" className="text-[#1f3a68] text-2xl" aria-label="Back">←</Link>
      </header>
      <main className="max-w-5xl mx-auto p-6 grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-6">
        <section>
          <label className="block text-sm font-semibold text-[#1f3a68] mb-1" htmlFor="mentor-q">Search mentors</label>
          <input id="mentor-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email, organization or specialization"
            className="w-full border border-[#5B8FCF] rounded-md px-3 py-2 mb-3" />
          {error && <p role="alert" className="text-sm text-red-600 mb-2">{error}</p>}
          {rows === null && <p className="text-gray-500 text-sm">Loading…</p>}
          {rows && rows.length === 0 && <p className="text-gray-500 text-sm">No mentors match.</p>}
          <ul className="space-y-2">
            {(rows || []).map((m) => (
              <li key={m.email}>
                <button onClick={() => open(m)} className={`w-full text-left rounded-lg border px-3 py-2 ${selected?.email === m.email ? "border-[#1f3a68] bg-[#eef4fb]" : "hover:bg-gray-50"}`}>
                  <span className="font-semibold text-[#1f3a68]">{m.fullName}</span>
                  {m.status !== "Active" && <span className="ml-1 text-xs text-amber-700">({m.status})</span>}
                  <span className="block text-xs text-gray-600">{m.email}{m.organization ? ` · ${m.organization}` : ""}</span>
                  <span className="block text-xs text-gray-600">{(m.specializations || []).join(", ") || "No specialization listed"}</span>
                  <span className="block text-xs mt-1">
                    {m.hackathonsCount} hackathon{m.hackathonsCount === 1 ? "" : "s"} · {m.questionsAnswered} answers · {m.messagesPosted} messages · {m.filesShared} files · last active {when(m.lastActive)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section>
          {!selected && <p className="text-gray-500 text-center py-16">Select a mentor to see their history.</p>}
          {selected && !history && !error && <p className="text-gray-500 text-center py-16">Loading history…</p>}
          {history && (
            <div>
              <h2 className="text-lg font-bold text-[#1f3a68]">{history.mentor.fullName}</h2>
              <p className="text-sm text-gray-600 mb-1">{history.mentor.email}{history.mentor.organization ? ` · ${history.mentor.organization}` : ""} · joined {when(history.mentor.createdAt)}</p>
              {history.mentor.bio && <p className="text-sm mb-1">{history.mentor.bio}</p>}
              <p className="text-sm mb-4">🎓 {history.certificates} mentor certificate{history.certificates === 1 ? "" : "s"}</p>

              <h3 className="font-semibold text-[#1f3a68] mb-2">Hackathons ({history.hackathons.length})</h3>
              {history.hackathons.length === 0 ? <p className="text-sm text-gray-500 mb-4">No hackathon activity yet.</p> : (
                <div className="overflow-x-auto mb-6">
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-xs text-gray-500"><th className="py-1">Hackathon</th><th>Status</th><th className="text-right">Answers</th><th className="text-right">Messages</th><th className="text-right">Files (downloads)</th></tr></thead>
                    <tbody>
                      {history.hackathons.map((h) => (
                        <tr key={h.id} className="border-t">
                          <td className="py-1.5">
                            <Link to={`/hackathon-details/${h.id}`} className="font-semibold hover:underline">{h.title}</Link>
                            <span className="block text-xs text-gray-500">{h.startDate} → {h.endDate}{h.assigned ? " · currently assigned" : ""}{h.certificate ? " · 🎓" : ""}</span>
                          </td>
                          <td className={PHASE_CLS[h.status]}>{h.closed ? "Closed" : h.status}</td>
                          <td className="text-right">{h.questionsAnswered}</td>
                          <td className="text-right">{h.messages}</td>
                          <td className="text-right">{h.files} ({h.downloads})</td>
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

export default MentorHistoryPage;
