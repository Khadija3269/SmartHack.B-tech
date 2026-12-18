import { Link, useNavigate, useParams } from "react-router-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { currentUser } from "@/lib/auth";
import {
  deleteSharedFile, downloadSharedFile, fetchFileShares, fileShareContacts, sendSharedFiles,
} from "@/lib/store";
import { MENTOR_FILE_ACCEPT_ATTR, MENTOR_MAX_FILE_BYTES, MENTOR_MAX_FILES, fileKind, validateMentorFileMeta } from "@/lib/validation";

const KIND_ICON = { video: "🎬", image: "🖼️", archive: "🗜️", document: "📄", other: "📎" };
const fmtSize = (b) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round((b || 0) / 1024))} KB`);
const fmtWhen = (t) => (t ? new Date(t).toLocaleString() : "");
const ALLOWED_HINT = `PDF, Word, PowerPoint, Excel, CSV, ZIP, images and videos (.mp4, .mov, .webm) — up to ${MENTOR_MAX_FILE_BYTES / 1024 / 1024} MB each, ${MENTOR_MAX_FILES} files at a time`;

// Private file exchange between participants and the mentor assigned to their hackathon.
//  • Participants send files to their mentor and download what the mentor sent them.
//  • The mentor sends files to one or more participants or a whole team, and downloads theirs.
//  • Admins / the hackathon's organizers can see everything (read-only, can remove files).
function SharedFilesPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const me = currentUser();
  const myEmail = (me?.email || "").toLowerCase();
  const [ctx, setCtx] = useState(null);
  const [shares, setShares] = useState([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState("");
  const [files, setFiles] = useState([]);
  const [fileError, setFileError] = useState("");
  const [note, setNote] = useState("");
  const [target, setTarget] = useState(""); // mentor: "team:<id>" or a participant email
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState(null);
  const [flash, setFlash] = useState({ type: "", text: "" });
  const [tab, setTab] = useState("received");
  const fileInput = useRef(null);

  const load = async () => {
    try {
      const [c, list] = await Promise.all([fileShareContacts(id), fetchFileShares(id)]);
      setCtx(c); setShares(list); setDenied("");
      if (c.mode === "moderator") setTab("all");
    } catch (e) {
      setDenied(e.message || "You can't view these files.");
    } finally { setLoading(false); }
  };
  useEffect(() => {
    if (!me) { navigate("/login"); return; }
    load();
  }, [id]);

  const nameOf = useMemo(() => {
    const m = new Map();
    (ctx?.participants || []).forEach((p) => m.set(p.email, p.name));
    if (ctx?.mentor) m.set(ctx.mentor.email, ctx.mentor.name);
    return (e) => m.get(e) || e;
  }, [ctx]);

  const pickFiles = (list) => {
    const next = [...files, ...Array.from(list || [])];
    if (next.length > MENTOR_MAX_FILES) { setFileError(`Send at most ${MENTOR_MAX_FILES} files at a time.`); return; }
    const bad = next.map((f) => validateMentorFileMeta(f.name, f.size)).find(Boolean);
    setFileError(bad || "");
    if (!bad) setFiles(next);
    if (fileInput.current) fileInput.current.value = "";
  };

  const send = async (e) => {
    e.preventDefault();
    if (!files.length) { setFlash({ type: "error", text: "Choose at least one file to send." }); return; }
    let to = {};
    if (ctx.mode === "mentor") {
      if (!target) { setFlash({ type: "error", text: "Choose a participant or a team to send the files to." }); return; }
      to = target.startsWith("team:") ? { teamId: target.slice(5) } : { emails: [target] };
    }
    setSending(true); setFlash({ type: "", text: "" }); setProgress({ done: 0, total: files.length });
    try {
      const { sent, failed } = await sendSharedFiles(id, files, { note: note.trim(), to }, (done, total) => setProgress({ done, total }));
      if (sent.length) { setFiles([]); setNote(""); }
      if (failed.length && sent.length) setFlash({ type: "warn", text: `Sent ${sent.length} file(s), but some failed: ${failed.join(" ")}` });
      else if (failed.length) setFlash({ type: "error", text: failed.join(" ") });
      else setFlash({ type: "ok", text: `Sent ${sent.length} file${sent.length === 1 ? "" : "s"}. ${ctx.mode === "participant" ? "Your mentor" : "The recipients"} have been notified.` });
      setTab("sent");
    } finally {
      setSending(false); setProgress(null);
      load();
    }
  };

  const download = async (s) => {
    try { await downloadSharedFile(s); load(); }
    catch (e) { setFlash({ type: "error", text: e.message }); }
  };
  const remove = async (s) => {
    if (!confirm(`Delete "${s.name}"? It will no longer be available to download.`)) return;
    try { await deleteSharedFile(s.id); load(); }
    catch (e) { setFlash({ type: "error", text: e.message }); }
  };

  const received = shares.filter((s) => s.recipientEmails.includes(myEmail));
  const sent = shares.filter((s) => s.senderEmail === myEmail);
  const shown = tab === "all" ? shares : tab === "sent" ? sent : received;
  const backTo = me?.role === "mentor" ? "/mentor-dashboard" : me?.role === "participant" ? "/participant-dashboard" : `/hackathon-details/${id}`;
  const canSend = ctx && !ctx.hackathon.closed && (ctx.mode === "mentor" || (ctx.mode === "participant" && ctx.mentor));

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="dashboard" />
      <header className="bg-[#a8c5e8] px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-[#1f3a68] text-xl font-bold">Shared files</h1>
          <p className="text-sm text-[#1f3a68]">
            {ctx?.hackathon?.title || "…"}
            {ctx?.mode === "participant" && ctx.mentor && <> · between you and your mentor <strong>{ctx.mentor.name}</strong></>}
            {ctx?.mode === "mentor" && <> · between you and your participants</>}
          </p>
        </div>
        <Link to={backTo} className="text-[#1f3a68] text-2xl" aria-label="Back">←</Link>
      </header>

      <main className="max-w-3xl mx-auto p-6">
        {flash.text && (
          <p role={flash.type === "error" ? "alert" : "status"} className={`mb-4 rounded border px-3 py-2 text-sm ${flash.type === "error" ? "bg-red-50 border-red-300 text-red-700" : flash.type === "warn" ? "bg-amber-50 border-amber-300 text-amber-800" : "bg-green-50 border-green-300 text-green-800"}`}>
            {flash.text}
          </p>
        )}

        {loading && <p className="text-gray-500 text-center py-10">Loading…</p>}
        {!loading && denied && (
          <p className="text-center text-gray-600 py-10">{denied} <Link to={`/hackathon-details/${id}`} className="underline">Go to the hackathon</Link></p>
        )}

        {!loading && !denied && ctx && (
          <>
            {ctx.mode === "participant" && !ctx.mentor && (
              <p className="mb-4 rounded border bg-amber-50 border-amber-300 px-3 py-2 text-sm text-amber-800">This hackathon doesn't have a mentor assigned yet, so there's no one to send files to.</p>
            )}
            {ctx.hackathon.closed && (
              <p className="mb-4 rounded border bg-gray-50 px-3 py-2 text-sm text-gray-700">This hackathon is closed. You can still download the files below, but no new files can be sent.</p>
            )}

            {canSend && (
              <form onSubmit={send} className="mb-6 rounded-xl border border-[#5B8FCF] p-4 bg-[#f4f8fd]" aria-label="Send files">
                <p className="font-semibold text-[#1f3a68] mb-2">
                  {ctx.mode === "participant" ? `Send files to your mentor (${ctx.mentor.name})` : "Send files to participants"}
                </p>
                {ctx.mode === "mentor" && (
                  <div className="mb-2">
                    <label htmlFor="sf-to" className="block text-sm font-semibold text-[#1f3a68] mb-1">Send to</label>
                    <select id="sf-to" value={target} onChange={(e) => setTarget(e.target.value)} className="w-full border rounded px-3 py-2 text-sm bg-white">
                      <option value="">— Choose a participant or team —</option>
                      {ctx.teams.length > 0 && (
                        <optgroup label="Whole team">
                          {ctx.teams.map((t) => <option key={t.id} value={`team:${t.id}`}>👥 {t.name} ({t.members.length} member{t.members.length === 1 ? "" : "s"})</option>)}
                        </optgroup>
                      )}
                      <optgroup label="One participant">
                        {ctx.participants.map((p) => <option key={p.email} value={p.email}>{p.name}{p.teamName ? ` — ${p.teamName}` : ""} ({p.email})</option>)}
                      </optgroup>
                    </select>
                    {ctx.participants.length === 0 && <p className="text-xs text-gray-500 mt-1">No participants have joined this hackathon yet.</p>}
                  </div>
                )}
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); pickFiles(e.dataTransfer.files); }}
                  className="rounded border-2 border-dashed border-[#5B8FCF]/50 bg-white px-3 py-3 text-sm text-center"
                >
                  <button type="button" onClick={() => fileInput.current?.click()} className="font-semibold text-[#1f3a68] underline">Choose files</button>
                  <span className="text-gray-500"> or drop them here</span>
                  <input ref={fileInput} type="file" multiple accept={MENTOR_FILE_ACCEPT_ATTR} className="hidden" onChange={(e) => pickFiles(e.target.files)} data-testid="share-file-input" />
                  <p className="text-xs text-gray-500 mt-1">Allowed: {ALLOWED_HINT}</p>
                </div>
                {fileError && <p role="alert" className="text-xs text-red-600 mt-1">{fileError}</p>}
                {files.length > 0 && (
                  <ul className="mt-2 space-y-1 text-sm">
                    {files.map((f, i) => (
                      <li key={i} className="flex items-center justify-between bg-white rounded border px-2 py-1">
                        <span>{KIND_ICON[fileKind(f.name)]} {f.name} <span className="text-gray-500">({fmtSize(f.size)})</span></span>
                        <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} className="text-red-600 font-bold px-1" aria-label={`Remove ${f.name}`}>×</button>
                      </li>
                    ))}
                  </ul>
                )}
                <label htmlFor="sf-note" className="block text-sm font-semibold text-[#1f3a68] mt-3 mb-1">Note (optional)</label>
                <textarea id="sf-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)}
                  placeholder={ctx.mode === "participant" ? "e.g. Here is our draft presentation — could you review slide 4?" : "e.g. Feedback on your design, see my comments in the PDF."}
                  className="w-full border rounded px-3 py-2 text-sm" />
                <div className="flex items-center justify-end gap-3 mt-3">
                  {progress && <span className="text-xs text-gray-600" role="status">Uploading {progress.done}/{progress.total}…</span>}
                  <button type="submit" disabled={sending} className="bg-[#1f3a68] text-white rounded px-5 py-2 text-sm font-semibold disabled:opacity-50">
                    {sending ? "Sending…" : "Send files"}
                  </button>
                </div>
              </form>
            )}

            <div className="flex items-center gap-2 mb-3 text-sm" role="tablist">
              {(ctx.mode === "moderator"
                ? [["all", `All files (${shares.length})`]]
                : [["received", `Received (${received.length})`], ["sent", `Sent (${sent.length})`]]
              ).map(([k, label]) => (
                <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`px-3 py-1 rounded-full border ${tab === k ? "bg-[#5B8FCF] text-white border-[#5B8FCF]" : "bg-white"}`}>{label}</button>
              ))}
            </div>

            {shown.length === 0 && (
              <p className="text-center text-gray-500 py-8">
                {tab === "sent" ? "You haven't sent any files yet." : tab === "all" ? "No files have been shared in this hackathon yet." : "No files have been shared with you yet."}
              </p>
            )}
            <ul className="space-y-3">
              {shown.map((s) => {
                const mine = s.senderEmail === myEmail;
                const toLabel = s.teamName ? `team ${s.teamName}` : s.recipientEmails.map(nameOf).join(", ");
                return (
                  <li key={s.id} className="rounded-xl border bg-white p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs text-gray-500">
                        {s.senderRole === "mentor" ? "🧭" : "🧑‍💻"} <strong className="text-[#1f3a68]">{mine ? "You" : s.senderName || s.senderEmail}</strong>
                        {" → "}<strong className="text-[#1f3a68]">{s.recipientEmails.includes(myEmail) && !s.teamName ? "you" : toLabel}</strong> · {fmtWhen(s.createdAt)}
                      </p>
                      {(mine || ctx.mode === "moderator") && (
                        <button onClick={() => remove(s)} className="text-xs text-red-600 underline">Delete</button>
                      )}
                    </div>
                    {s.note && <p className="mt-2 text-sm whitespace-pre-wrap">{s.note}</p>}
                    <button onClick={() => download(s)} className="mt-3 w-full text-left flex items-center gap-2 rounded border border-[#5B8FCF]/40 bg-[#f4f8fd] hover:bg-[#e6effa] px-3 py-2 text-sm">
                      <span className="text-xl">{KIND_ICON[s.kind] || "📎"}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block font-semibold truncate">{s.name}</span>
                        <span className="block text-xs text-gray-500">
                          {fmtSize(s.size)}
                          {mine && ` · downloaded by ${s.downloadedBy.length}/${s.recipientEmails.length}`}
                        </span>
                      </span>
                      <span className="text-[#1f3a68] font-semibold text-xs">⬇ Download</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </main>
    </div>
  );
}

export default SharedFilesPage;
