import { useState } from "react";
import { closeHackathon, closePreview, closingDateOf, isReadyToClose, statusOf } from "@/lib/store";

const ROLE_NAMES = { participant: "participants", judge: "judges", mentor: "mentors", organizer: "organizers", admin: "admins" };

// Member 3 — Ending notification → admin closes → automatic certificates.
// Shows what closing will do (certificates per role, winners, unjudged projects), then closes.
export function CloseHackathonButton({ hackathon, onClosed, className = "" }) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  if (!hackathon || hackathon.closed || statusOf(hackathon) !== "Ended" || hackathon.archivedReason === "deleted") return null;
  const ready = isReadyToClose(hackathon);

  const start = async () => {
    setOpen(true); setError(""); setResult(null); setPreview(null);
    try { setPreview(await closePreview(hackathon.id)); }
    catch (e) { setError(e.message || "Couldn't load the closing summary."); }
  };
  const doClose = async () => {
    setBusy(true); setError("");
    try {
      const out = await closeHackathon(hackathon.id, { confirm: true });
      setResult(out);
      onClosed?.(out);
    } catch (e) {
      setError(e.message || "Couldn't close the hackathon.");
    } finally { setBusy(false); }
  };

  return (
    <>
      <button
        onClick={start}
        className={`rounded font-semibold text-white ${ready ? "bg-purple-700 hover:bg-purple-800" : "bg-purple-500 hover:bg-purple-600"} ${className}`}
        title={ready ? "The closing date has arrived" : `Closing date: ${closingDateOf(hackathon)} — you can close it early`}
      >🔒 Close hackathon</button>

      {open && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={`Close ${hackathon.title}`}>
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full p-6 text-left text-sm text-gray-800">
            <h2 className="text-lg font-bold text-[#1f3a68] mb-1">Close “{hackathon.title}”?</h2>
            {!result && (
              <p className="text-gray-600 mb-3">
                Closing is final: the hackathon is locked (no more judging, edits or restoring), then PDF
                certificates are generated and emailed to everyone eligible.
                {!ready && <> Its closing date is <strong>{closingDateOf(hackathon)}</strong>, so you're closing it early.</>}
              </p>
            )}

            {!preview && !error && !result && <p className="text-gray-500">Loading summary…</p>}

            {preview && !result && (
              <div className="space-y-3">
                <div className="rounded-lg bg-[#eef4fb] p-3">
                  <p className="font-semibold mb-1">🎓 {preview.certificates} certificate{preview.certificates === 1 ? "" : "s"} will be issued</p>
                  <ul className="list-disc list-inside text-gray-700">
                    {Object.entries(preview.byRole).map(([role, n]) => <li key={role}>{n} {ROLE_NAMES[role] || role}</li>)}
                    {preview.certificates === 0 && <li>Nobody is eligible yet (no submissions or evaluations).</li>}
                  </ul>
                </div>
                {preview.winners.length > 0 && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 p-3">
                    <p className="font-semibold mb-1">🏆 Winners (certificates of achievement)</p>
                    <ul className="text-gray-700">
                      {preview.winners.map((w, i) => (
                        <li key={i}>{["", "🥇", "🥈", "🥉"][w.place]} {w.name}{w.team ? ` — ${w.team}` : ""}{w.project ? ` (“${w.project}”)` : ""}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {preview.unjudged > 0 && (
                  <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-red-700">
                    ⚠️ {preview.unjudged} of {preview.submissions} project{preview.submissions === 1 ? " has" : "s have"} not been judged. Closing ends judging —
                    those teams will still get participation certificates but can't place.
                  </p>
                )}
              </div>
            )}

            {result && (
              <div role="status" className="rounded-lg bg-green-50 border border-green-300 p-3 text-green-800">
                ✅ Closed. {result.certificates} certificate{result.certificates === 1 ? "" : "s"} generated
                {result.certificates ? " — they are being emailed now and are also available under “My Certificates”." : "."}
              </div>
            )}
            {error && <p role="alert" className="mt-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-red-700">{error}</p>}

            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setOpen(false)} className="px-4 py-1.5 rounded border">{result ? "Done" : "Cancel"}</button>
              {!result && (
                <button onClick={doClose} disabled={!preview || busy} className="px-4 py-1.5 rounded bg-purple-700 text-white font-semibold disabled:opacity-50">
                  {busy ? "Closing…" : "Close & send certificates"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
