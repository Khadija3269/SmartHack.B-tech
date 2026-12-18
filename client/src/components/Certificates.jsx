import { Link, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { currentUser } from "@/lib/auth";
import {
  downloadCertificate, getHackathons, hackathonCertificates, myCertificates, refreshHackathons, resendCertificate,
} from "@/lib/store";

const ROLE_LABEL = { participant: "Participation", judge: "Judge", mentor: "Mentor", organizer: "Organizer", admin: "Administrator" };
const PLACE = { 1: "🥇 1st Place", 2: "🥈 2nd Place", 3: "🥉 3rd Place" };
const dashFor = (role) => ({ admin: "/admin-dashboard", organizer: "/organizer-dashboard", judge: "/judge-dashboard", mentor: "/mentor-dashboard" }[role] || "/participant-dashboard");

function CertCard({ c, onDownload, admin, onResend }) {
  return (
    <li className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${c.place ? "bg-amber-50 border-amber-300" : "bg-[#f4f8fd] border-[#5B8FCF]/30"}`}>
      <div>
        <p className="font-bold text-[#1f3a68]">{c.hackathonTitle}</p>
        <p className="text-sm">
          {c.place ? <strong>{PLACE[c.place]}</strong> : <>{ROLE_LABEL[c.role]} certificate</>}
          {admin && <> · {c.recipientName} <span className="text-gray-500">({c.recipientEmail})</span></>}
        </p>
        <p className="text-xs text-gray-500">
          {c.startDate} → {c.endDate} · issued {new Date(c.createdAt).toLocaleDateString()} · ID <code>{c.code}</code>
          {admin && (c.emailedAt ? " · ✉️ emailed" : c.emailError ? <span className="text-red-600"> · ✉️ failed: {c.emailError}</span> : " · ✉️ sending…")}
        </p>
      </div>
      <div className="flex gap-2">
        {admin && <button onClick={() => onResend(c)} className="text-sm px-3 py-1.5 rounded border border-[#1f3a68] text-[#1f3a68] font-semibold">Resend email</button>}
        <button onClick={() => onDownload(c)} className="text-sm px-3 py-1.5 rounded bg-[#1f3a68] text-white font-semibold">⬇ Download PDF</button>
      </div>
    </li>
  );
}

// Member 2/3 — User Certificates. Everyone sees and downloads their own certificates; admins can
// also browse every hackathon's certificates and re-send the emails.
function CertificatesPage() {
  const navigate = useNavigate();
  const me = currentUser();
  const isAdminUser = me?.role === "admin";
  const [mine, setMine] = useState(null);
  const [tab, setTab] = useState("mine");
  const [hackId, setHackId] = useState("");
  const [all, setAll] = useState([]);
  const [msg, setMsg] = useState({ type: "", text: "" });
  const [code, setCode] = useState("");

  useEffect(() => {
    if (!me) { navigate("/login"); return; }
    myCertificates().then(setMine).catch((e) => { setMine([]); setMsg({ type: "error", text: e.message }); });
    if (isAdminUser) refreshHackathons();
  }, []);
  useEffect(() => {
    if (tab === "all" && isAdminUser) hackathonCertificates(hackId).then(setAll).catch((e) => setMsg({ type: "error", text: e.message }));
  }, [tab, hackId]);

  const download = async (c) => {
    try { await downloadCertificate(c); } catch (e) { setMsg({ type: "error", text: e.message }); }
  };
  const resend = async (c) => {
    try {
      await resendCertificate(c.id);
      setMsg({ type: "ok", text: `Certificate emailed again to ${c.recipientEmail}.` });
      setAll(await hackathonCertificates(hackId));
    } catch (e) { setMsg({ type: "error", text: e.message }); }
  };
  const closedHackathons = getHackathons().filter((h) => h.closed);

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="dashboard" />
      <header className="bg-[#a8c5e8] px-6 py-4 flex items-center justify-between">
        <h1 className="text-[#1f3a68] text-xl font-bold">🎓 Certificates</h1>
        <Link to={dashFor(me?.role)} className="text-[#1f3a68] text-2xl" aria-label="Back">←</Link>
      </header>
      <main className="max-w-3xl mx-auto p-6">
        {isAdminUser && (
          <div className="inline-flex rounded-md overflow-hidden border border-[#5B8FCF] mb-5">
            {[["mine", "My certificates"], ["all", "All issued certificates"]].map(([k, label]) => (
              <button key={k} onClick={() => setTab(k)} className={`px-4 py-1.5 text-sm font-semibold ${tab === k ? "bg-[#5B8FCF] text-white" : "bg-white text-[#1f3a68]"}`}>{label}</button>
            ))}
          </div>
        )}
        {msg.text && (
          <p role={msg.type === "error" ? "alert" : "status"} className={`mb-4 rounded border px-3 py-2 text-sm ${msg.type === "error" ? "bg-red-50 border-red-300 text-red-700" : "bg-green-50 border-green-300 text-green-800"}`}>{msg.text}</p>
        )}

        {tab === "mine" && (
          <>
            {mine === null && <p className="text-gray-500 text-center py-10">Loading…</p>}
            {mine && mine.length === 0 && (
              <p className="text-gray-600 text-center py-10">
                No certificates yet. Certificates are generated and emailed automatically once a hackathon you took part in is completed (or an admin closes it)
                {me?.role === "participant" ? " (your team needs to have submitted a project)" : me?.role === "judge" ? " (after you've evaluated at least one project)" : ""}.
              </p>
            )}
            <ul className="space-y-3">{(mine || []).map((c) => <CertCard key={c.id} c={c} onDownload={download} />)}</ul>
          </>
        )}

        {tab === "all" && isAdminUser && (
          <>
            <label className="text-sm font-semibold text-[#1f3a68]">Hackathon{" "}
              <select value={hackId} onChange={(e) => setHackId(e.target.value)} className="ml-2 border border-[#5B8FCF] rounded-md px-3 py-1.5 font-normal">
                <option value="">All closed hackathons</option>
                {closedHackathons.map((h) => <option key={h.id} value={h.id}>{h.title}</option>)}
              </select>
            </label>
            <p className="text-sm text-gray-600 my-3">{all.length} certificate{all.length === 1 ? "" : "s"}.</p>
            <ul className="space-y-3">{all.map((c) => <CertCard key={c.id} c={c} admin onDownload={download} onResend={resend} />)}</ul>
          </>
        )}

        <form onSubmit={(e) => { e.preventDefault(); if (code.trim()) navigate(`/verify-certificate/${encodeURIComponent(code.trim())}`); }}
          className="mt-10 rounded-xl border p-4 flex flex-wrap items-end gap-2">
          <label className="flex-1 text-sm font-semibold text-[#1f3a68]">Verify a certificate ID
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="HH-PAR-2026-XXXX-XXXX" className="mt-1 w-full border rounded px-3 py-2 font-normal" />
          </label>
          <button className="px-4 py-2 rounded bg-[#5B8FCF] text-white text-sm font-semibold">Verify</button>
        </form>
      </main>
    </div>
  );
}

export default CertificatesPage;
