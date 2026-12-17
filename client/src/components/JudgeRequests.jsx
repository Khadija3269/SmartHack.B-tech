import { useState } from "react";
import { Link } from "react-router-dom";
import { categoriesOf, respondToJudgeRequest } from "@/lib/store";
import { StatusBadge } from "@/components/StatusBadge";

const MIN_REASON = 10;

// Judging requests waiting for the logged-in judge's answer. Accepting adds the hackathon's
// projects to "Assigned Projects"; declining needs a reason, which is sent to the organizer.
export function JudgeRequests({ requests, onAnswered }) {
  const [decliningId, setDecliningId] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState({ type: "", text: "" });

  if (!requests.length && !msg.text) return null;

  const answer = async (req, decision) => {
    if (decision === "decline" && reason.trim().length < MIN_REASON) {
      setMsg({ type: "error", text: `Please write a reason (at least ${MIN_REASON} characters) so the organizer knows why.` });
      return;
    }
    setBusy(req.request.id); setMsg({ type: "", text: "" });
    try {
      await respondToJudgeRequest(req.request.id, decision, decision === "decline" ? reason.trim() : "");
      setMsg({ type: "ok", text: decision === "accept"
        ? `You're now a judge for "${req.hackathon.title}". Its projects appear under Assigned Projects.`
        : `You declined "${req.hackathon.title}". The organizer has been told why.` });
      setDecliningId(null); setReason("");
      onAnswered?.();
    } catch (e) {
      setMsg({ type: "error", text: e.message || "Couldn't send your answer." });
    } finally { setBusy(null); }
  };

  return (
    <section className="rounded-xl border-2 border-amber-300 bg-amber-50 p-6 mb-6" aria-labelledby="judge-requests-title">
      <h2 id="judge-requests-title" className="text-lg font-bold text-[#1f3a68] mb-1">
        ⚖️ Judging requests {requests.length > 0 && <span className="text-sm font-semibold text-amber-800">({requests.length} waiting)</span>}
      </h2>
      <p className="text-sm text-gray-600 mb-4">Organizers have asked you to judge these hackathons. Accept to start judging, or decline with a reason.</p>
      {msg.text && (
        <p role={msg.type === "error" ? "alert" : "status"} className={`mb-3 rounded border px-3 py-2 text-sm ${msg.type === "error" ? "bg-red-50 border-red-300 text-red-700" : "bg-green-50 border-green-300 text-green-800"}`}>{msg.text}</p>
      )}
      <ul className="space-y-3">
        {requests.map((r) => (
          <li key={r.request.id} className="rounded-lg bg-white border p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Link to={`/hackathon-details/${r.hackathon.id}`} className="font-bold text-[#1f3a68] hover:underline">{r.hackathon.title}</Link>
              <StatusBadge hackathon={r.hackathon} />
            </div>
            <p className="text-sm text-gray-700 mt-1">
              📅 {r.hackathon.startDate} → {r.hackathon.endDate} · 📍 {r.hackathon.location} · 🏷️ {categoriesOf(r.hackathon).join(", ")}
            </p>
            {r.request.requestedAt && <p className="text-xs text-gray-500 mt-0.5">Requested {new Date(r.request.requestedAt).toLocaleDateString()}</p>}

            {decliningId === r.request.id ? (
              <div className="mt-3">
                <label htmlFor={`reason-${r.request.id}`} className="block text-sm font-semibold text-[#1f3a68]">Why are you declining? <span className="text-red-600">*</span></label>
                <textarea id={`reason-${r.request.id}`} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. I'm travelling on those dates, or this topic is outside my expertise."
                  className="w-full border rounded px-3 py-2 text-sm mt-1" />
                <p className="text-xs text-gray-500">{reason.trim().length}/{MIN_REASON} characters minimum · the organizer will see this.</p>
                <div className="flex gap-2 mt-2">
                  <button onClick={() => answer(r, "decline")} disabled={busy === r.request.id || reason.trim().length < MIN_REASON}
                    className="px-4 py-1.5 rounded bg-red-600 text-white text-sm font-semibold disabled:opacity-50">
                    {busy === r.request.id ? "Sending…" : "Send decline"}
                  </button>
                  <button onClick={() => { setDecliningId(null); setReason(""); }} className="px-4 py-1.5 rounded border text-sm">Cancel</button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2 mt-3">
                <button onClick={() => answer(r, "accept")} disabled={busy === r.request.id}
                  className="px-4 py-1.5 rounded bg-green-600 text-white text-sm font-semibold disabled:opacity-50">✓ Accept</button>
                <button onClick={() => { setDecliningId(r.request.id); setReason(""); setMsg({ type: "", text: "" }); }} disabled={busy === r.request.id}
                  className="px-4 py-1.5 rounded border border-red-500 text-red-600 text-sm font-semibold">✗ Decline</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
