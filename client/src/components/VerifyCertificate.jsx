import { Link, useNavigate, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { verifyCertificate } from "@/lib/store";

const ROLE_LABEL = { participant: "Participant", judge: "Judge", mentor: "Mentor", organizer: "Organizer", admin: "Administrator" };
const PLACE = { 1: "1st Place winner", 2: "2nd Place winner", 3: "3rd Place winner" };

// Public page — no login needed. Anyone (the holder, an employer, a university) types a
// certificate ID and sees who it was issued to, for which role and hackathon, and whether it is valid.
// Reachable as /verify-certificate (search box) and /verify-certificate/<ID> (direct link / QR).
function VerifyCertificatePage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [input, setInput] = useState(code || "");
  const [state, setState] = useState(code ? { loading: true } : {});

  useEffect(() => {
    setInput(code || "");
    if (!code) { setState({}); return; }
    setState({ loading: true });
    verifyCertificate(code).then((c) => setState({ c })).catch((e) => setState({ error: e.message }));
  }, [code]);

  const search = (e) => {
    e.preventDefault();
    const id = input.trim().toUpperCase().replace(/\s+/g, "");
    if (!id) { setState({ error: "Enter a certificate ID." }); return; }
    if (id === (code || "").toUpperCase()) {
      setState({ loading: true });
      verifyCertificate(id).then((c) => setState({ c })).catch((err) => setState({ error: err.message }));
    } else navigate(`/verify-certificate/${encodeURIComponent(id)}`);
  };

  const c = state.c;
  return (
    <div className="min-h-screen bg-white">
      <SiteHeader />
      <main className="max-w-xl mx-auto p-8">
        <h1 className="text-2xl font-bold text-[#1f3a68] mb-2 text-center">Certificate verification</h1>
        <p className="text-sm text-gray-600 mb-6 text-center">Enter the Certificate ID printed at the bottom of a HackHub certificate.</p>

        <form onSubmit={search} className="flex gap-2 mb-6" role="search">
          <label htmlFor="cert-id" className="sr-only">Certificate ID</label>
          <input id="cert-id" value={input} onChange={(e) => setInput(e.target.value)} placeholder="e.g. HH-PAR-2026-7F3A-91C2"
            className="flex-1 border border-[#5B8FCF] rounded px-3 py-2 font-mono uppercase" autoComplete="off" />
          <button className="px-5 py-2 rounded bg-[#1f3a68] text-white text-sm font-semibold">Verify</button>
        </form>

        {state.loading && <p className="text-gray-500 text-center">Checking…</p>}
        {state.error && (
          <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-6 text-red-700">
            ❌ <strong>Not valid.</strong> {state.error}
            {code && <div className="text-sm mt-1">ID checked: <code>{code}</code></div>}
          </div>
        )}
        {c && (
          <div role="status" className={`rounded-xl border p-6 text-gray-800 ${c.valid ? "border-green-300 bg-green-50" : "border-red-300 bg-red-50"}`}>
            <p className={`font-bold text-lg mb-3 ${c.valid ? "text-green-800" : "text-red-700"}`}>
              {c.valid ? "✅ Genuine HackHub certificate" : "❌ This certificate is not valid"}
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="font-semibold">Certificate holder</dt><dd>{c.recipientName}</dd>
              <dt className="font-semibold">Role</dt><dd>{ROLE_LABEL[c.role] || c.role}{c.place ? ` — ${PLACE[c.place]}` : ""}</dd>
              <dt className="font-semibold">Hackathon</dt><dd>{c.hackathonTitle}</dd>
              <dt className="font-semibold">Dates</dt><dd>{c.startDate} → {c.endDate}{c.location ? ` · ${c.location}` : ""}</dd>
              {c.teamName && (<><dt className="font-semibold">Team</dt><dd>{c.teamName}</dd></>)}
              <dt className="font-semibold">Issued</dt><dd>{c.issuedAt ? new Date(c.issuedAt).toLocaleDateString() : "—"}</dd>
              <dt className="font-semibold">Validity</dt>
              <dd><span className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold ${c.valid ? "bg-green-200 text-green-900" : "bg-red-200 text-red-900"}`}>{c.validity || (c.valid ? "Valid" : "Invalid")}</span></dd>
              {c.signedBy && (<><dt className="font-semibold">Signed by</dt><dd>{c.signedBy.name}, {c.signedBy.title}{c.digitallySigned ? " · 🔏 digital seal verified" : ""}</dd></>)}
              <dt className="font-semibold">Certificate ID</dt><dd><code>{c.code}</code></dd>
            </dl>
          </div>
        )}
        <p className="text-center"><Link to="/" className="inline-block mt-6 text-[#5B8FCF] underline">HackHub home</Link></p>
      </main>
    </div>
  );
}

export default VerifyCertificatePage;
