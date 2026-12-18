import { Link, useNavigate } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { currentUser } from "@/lib/auth";
import { deleteSharedFile, downloadSharedFile, fetchAllFileShares } from "@/lib/store";

const KIND_ICON = { video: "🎬", image: "🖼️", archive: "🗜️", document: "📄", other: "📎" };
const fmtSize = (b) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round((b || 0) / 1024))} KB`);
const fmtWhen = (t) => (t ? new Date(t).toLocaleString() : "");

// Admin overview of every file exchanged between mentors and participants, across all hackathons.
// Read-only apart from downloading a file or removing it.
function AdminSharedFilesPage() {
  const navigate = useNavigate();
  const me = currentUser();
  const [shares, setShares] = useState(null);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [hackathon, setHackathon] = useState("");
  const [direction, setDirection] = useState("all"); // all | mentor | participant
  const [q, setQ] = useState("");

  const load = async () => {
    try { setShares(await fetchAllFileShares()); setError(""); }
    catch (e) { setError(e.message || "Couldn't load the shared files."); setShares([]); }
  };
  useEffect(() => {
    if (!me) { navigate("/login"); return; }
    if (me.role !== "admin") { navigate("/"); return; }
    load();
  }, []);

  const hackathons = useMemo(() => {
    const m = new Map();
    (shares || []).forEach((s) => m.set(s.hackathonId, s.hackathonTitle));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [shares]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (shares || []).filter((s) => {
      if (hackathon && s.hackathonId !== hackathon) return false;
      if (direction !== "all" && s.senderRole !== direction) return false;
      if (!needle) return true;
      return [s.name, s.note, s.senderName, s.senderEmail, s.teamName, s.hackathonTitle, ...s.recipients.flatMap((r) => [r.name, r.email])]
        .some((v) => String(v || "").toLowerCase().includes(needle));
    });
  }, [shares, hackathon, direction, q]);

  const download = async (s) => {
    try { await downloadSharedFile(s); setFlash(""); }
    catch (e) { setFlash(e.message); }
  };
  const remove = async (s) => {
    if (!confirm(`Delete "${s.name}"? It will no longer be available to download.`)) return;
    try { await deleteSharedFile(s.id); load(); }
    catch (e) { setFlash(e.message); }
  };

  const filtered = hackathon || direction !== "all" || q.trim();

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="dashboard" />
      <header className="bg-[#a8c5e8] px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-[#1f3a68] text-xl font-bold">Shared files</h1>
          <p className="text-sm text-[#1f3a68]">Files exchanged between mentors and participants</p>
        </div>
        <Link to="/admin-dashboard" className="text-[#1f3a68] text-2xl" aria-label="Back">←</Link>
      </header>

      <main className="max-w-3xl mx-auto p-6">
        {(error || flash) && <p role="alert" className="mb-4 rounded border bg-red-50 border-red-300 text-red-700 px-3 py-2 text-sm">{error || flash}</p>}

        <div className="grid sm:grid-cols-[1fr_auto] gap-2 mb-3">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search shared files"
            placeholder="Search by file, person, team, note or hackathon"
            className="w-full border border-[#5B8FCF] rounded-md px-3 py-2 text-sm" />
          <select value={hackathon} onChange={(e) => setHackathon(e.target.value)} aria-label="Filter by hackathon"
            className="border border-[#5B8FCF] rounded-md px-3 py-2 text-sm bg-white">
            <option value="">All hackathons</option>
            {hackathons.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 mb-3 text-sm" role="tablist">
          {[["all", "All files"], ["mentor", "Mentor → Participants"], ["participant", "Participant → Mentor"]].map(([k, label]) => {
            const n = (shares || []).filter((s) => (!hackathon || s.hackathonId === hackathon) && (k === "all" || s.senderRole === k)).length;
            return (
              <button key={k} role="tab" aria-selected={direction === k} onClick={() => setDirection(k)}
                className={`px-3 py-1 rounded-full border ${direction === k ? "bg-[#5B8FCF] text-white border-[#5B8FCF]" : "bg-white"}`}>
                {label} ({n})
              </button>
            );
          })}
        </div>

        {shares === null && <p className="text-gray-500 text-center py-10">Loading…</p>}
        {shares && !error && shown.length === 0 && (
          <p className="text-center text-gray-500 py-8">{filtered ? "No files match your filters." : "No files have been shared yet."}</p>
        )}

        <ul className="space-y-3">
          {shown.map((s) => {
            const toLabel = s.teamName ? `team ${s.teamName}` : s.recipients.map((r) => r.name).join(", ");
            return (
              <li key={s.id} className="rounded-xl border bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs text-gray-500">
                    {s.senderRole === "mentor" ? "🧭" : "🧑‍💻"} <strong className="text-[#1f3a68]">{s.senderName}</strong>
                    {" → "}<strong className="text-[#1f3a68]">{toLabel}</strong> · {fmtWhen(s.createdAt)}
                  </p>
                  <button onClick={() => remove(s)} className="text-xs text-red-600 underline shrink-0">Delete</button>
                </div>
                <p className="mt-1 text-xs">
                  <Link to={`/hackathon-details/${s.hackathonId}`} className="inline-block bg-[#cfe0f3] text-[#1f3a68] rounded-full px-2 py-0.5 font-semibold hover:underline">{s.hackathonTitle}</Link>
                </p>
                {s.note && <p className="mt-2 text-sm whitespace-pre-wrap">{s.note}</p>}
                <button onClick={() => download(s)} className="mt-3 w-full text-left flex items-center gap-2 rounded border border-[#5B8FCF]/40 bg-[#f4f8fd] hover:bg-[#e6effa] px-3 py-2 text-sm">
                  <span className="text-xl">{KIND_ICON[s.kind] || "📎"}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold truncate">{s.name}</span>
                    <span className="block text-xs text-gray-500">{fmtSize(s.size)} · downloaded by {s.downloadedBy.length}/{s.recipientEmails.length}</span>
                  </span>
                  <span className="text-[#1f3a68] font-semibold text-xs">⬇ Download</span>
                </button>
              </li>
            );
          })}
        </ul>
      </main>
    </div>
  );
}

export default AdminSharedFilesPage;
