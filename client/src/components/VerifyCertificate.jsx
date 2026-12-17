import { Link, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { verifyCertificate } from "@/lib/store";

const ROLE_LABEL = { participant: "Participant", judge: "Judge", mentor: "Mentor", organizer: "Organizer", admin: "Administrator" };

// Public page: anyone (an employer, a university) can confirm a HackHub certificate is genuine.
function VerifyCertificatePage() {
  const { code } = useParams();
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    verifyCertificate(code).then((c) => setState({ c })).catch((e) => setState({ error: e.message }));
  }, [code]);
  const c = state.c;
  return (
    <div className="min-h-screen bg-white">
      <SiteHeader />
      <main className="max-w-xl mx-auto p-8 text-center">
        <h1 className="text-2xl font-bold text-[#1f3a68] mb-6">Certificate verification</h1>
        {state.loading && <p className="text-gray-500">Checking…</p>}
        {state.error && (
          <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-6 text-red-700">
            ❌ <strong>Not valid.</strong> {state.error} <div className="text-sm mt-1">ID checked: <code>{code}</code></div>
          </div>
        )}
        {c && (
          <div className="rounded-xl border border-green-300 bg-green-50 p-6 text-left text-gray-800">
            <p className="text-green-800 font-bold text-lg mb-2">✅ Genuine HackHub certificate</p>
            <p><strong>Awarded to:</strong> {c.recipientName}</p>
            <p><strong>As:</strong> {c.place ? `${["", "1st", "2nd", "3rd"][c.place]} place winner` : ROLE_LABEL[c.role]}</p>
            <p><strong>Hackathon:</strong> {c.hackathonTitle} ({c.startDate} → {c.endDate})</p>
            <p><strong>Issued:</strong> {new Date(c.issuedAt).toLocaleDateString()}</p>
            <p className="text-sm text-gray-500 mt-2">Certificate ID: <code>{c.code}</code></p>
          </div>
        )}
        <Link to="/" className="inline-block mt-6 text-[#5B8FCF] underline">HackHub home</Link>
      </main>
    </div>
  );
}

export default VerifyCertificatePage;
