import { Link, useNavigate, useParams } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { currentUser } from "@/lib/auth";
import {
  deleteMentorMessage, downloadMentorFile, fetchMentorMessages, getHackathon, mentorForHackathon,
  postMentorMessage, refreshHackathons, refreshMentorAssignments, refreshRegistrations,
} from "@/lib/store";
import { StatusBadge } from "@/components/StatusBadge";
import { MENTOR_FILE_ACCEPT_ATTR, MENTOR_FILE_HINT, MENTOR_MAX_FILES, fileKind, validateMentorFileMeta } from "@/lib/validation";

const KIND_ICON = { video: "🎬", image: "🖼️", archive: "🗜️", document: "📄", other: "📎" };
const fmtSize = (b) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const fmtWhen = (t) => (t ? new Date(t).toLocaleString() : "");

// Member 2 — Mentor Communication. The assigned mentor posts messages with files and videos;
// registered participants read them and download the files. Organizers/admins can moderate.
function MentorResourcesPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const me = currentUser();
  const [hackathon, setHackathon] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState("");
  const [text, setText] = useState("");
  const [files, setFiles] = useState([]);
  const [fileError, setFileError] = useState("");
  const [posting, setPosting] = useState(false);
  const [progress, setProgress] = useState(null);
  const [flash, setFlash] = useState({ type: "", text: "" });
  const [filter, setFilter] = useState("all");
  const fileInput = useRef(null);

  const isMentor = me?.role === "mentor" && (mentorForHackathon(id) || "").toLowerCase() === (me?.email || "").toLowerCase();
  const canModerate = me?.role === "admin" || me?.role === "organizer";

  const load = async () => {
    try {
      setMessages(await fetchMentorMessages(id));
      setDenied("");
    } catch (e) {
      setDenied(e.message || "You can't view this mentor channel.");
    } finally { setLoading(false); }
  };

  useEffect(() => {
    if (!me) { navigate("/login"); return; }
    Promise.all([refreshHackathons(), refreshMentorAssignments(), refreshRegistrations()]).finally(() => {
      setHackathon(getHackathon(id) || null);
      load();
    });
  }, [id]);

  const pickFiles = (list) => {
    const next = [...files, ...Array.from(list || [])].slice(0, MENTOR_MAX_FILES + 1);
    if (next.length > MENTOR_MAX_FILES) { setFileError(`Attach at most ${MENTOR_MAX_FILES} files per message.`); return; }
    const bad = next.map((f) => validateMentorFileMeta(f.name, f.size)).find(Boolean);
    setFileError(bad || "");
    if (!bad) setFiles(next);
    if (fileInput.current) fileInput.current.value = "";
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() && !files.length) { setFlash({ type: "error", text: "Write a message or attach a file." }); return; }
    setPosting(true); setFlash({ type: "", text: "" });
    setProgress(files.length ? { done: 0, total: files.length } : null);
    try {
      await postMentorMessage(id, text.trim(), files, (done, total) => setProgress({ done, total }));
      setText(""); setFiles([]);
      setFlash({ type: "ok", text: "Posted. Participants have been notified." });
    } catch (err) {
      setFlash({ type: err.partial ? "warn" : "error", text: err.message });
      if (err.partial) { setText(""); setFiles([]); }
    } finally {
      setPosting(false); setProgress(null);
      load();
    }
  };

  const download = async (att) => {
    try { await downloadMentorFile(att); }
    catch (e) { setFlash({ type: "error", text: e.message }); }
  };
  const remove = async (m) => {
    if (!confirm("Delete this message and its files? Participants will no longer be able to download them.")) return;
    try { await deleteMentorMessage(m.id); load(); }
    catch (e) { setFlash({ type: "error", text: e.message }); }
  };

  const shown = messages.filter((m) => filter === "all" || (filter === "files" ? m.attachments.length : m.attachments.some((a) => a.kind === "video")));
  const backTo = me?.role === "mentor" ? "/mentor-dashboard" : `/hackathon-details/${id}`;

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="dashboard" />
      <header className="bg-[#a8c5e8] px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-[#1f3a68] text-xl font-bold">Mentor messages &amp; files</h1>
          {hackathon && <p className="text-sm text-[#1f3a68] flex items-center gap-2">{hackathon.title} <StatusBadge hackathon={hackathon} /></p>}
        </div>
        <Link to={backTo} className="text-[#1f3a68] text-2xl" aria-label="Back">←</Link>
      </header>

      <main className="max-w-3xl mx-auto p-6">
        {flash.text && (
          <p role={flash.type === "error" ? "alert" : "status"} className={`mb-4 rounded border px-3 py-2 text-sm ${flash.type === "error" ? "bg-red-50 border-red-300 text-red-700" : flash.type === "warn" ? "bg-amber-50 border-amber-300 text-amber-800" : "bg-green-50 border-green-300 text-green-800"}`}>
            {flash.text}
          </p>
        )}

        {isMentor && !hackathon?.closed && (
          <form onSubmit={submit} className="mb-6 rounded-xl border border-[#5B8FCF] p-4 bg-[#f4f8fd]">
            <label htmlFor="mm-text" className="block font-semibold text-[#1f3a68] mb-1">Message to all participants</label>
            <textarea id="mm-text" rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
              placeholder="Tips, resources, reminders… attach slides, starter code or a video walkthrough."
              className="w-full border rounded px-3 py-2 text-sm" />
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); pickFiles(e.dataTransfer.files); }}
              className="mt-2 rounded border-2 border-dashed border-[#5B8FCF]/50 bg-white px-3 py-3 text-sm text-center"
            >
              <button type="button" onClick={() => fileInput.current?.click()} className="font-semibold text-[#1f3a68] underline">Attach files or videos</button>
              <span className="text-gray-500"> or drop them here</span>
              <input ref={fileInput} type="file" multiple accept={MENTOR_FILE_ACCEPT_ATTR} className="hidden" onChange={(e) => pickFiles(e.target.files)} data-testid="mentor-file-input" />
              <p className="text-xs text-gray-500 mt-1">{MENTOR_FILE_HINT}</p>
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
            <div className="flex items-center justify-end gap-3 mt-3">
              {progress && <span className="text-xs text-gray-600" role="status">Uploading {progress.done}/{progress.total}…</span>}
              <button type="submit" disabled={posting} className="bg-[#1f3a68] text-white rounded px-5 py-2 text-sm font-semibold disabled:opacity-50">
                {posting ? "Posting…" : "Post to participants"}
              </button>
            </div>
          </form>
        )}

        {loading && <p className="text-gray-500 text-center py-10">Loading…</p>}
        {!loading && denied && (
          <p className="text-center text-gray-600 py-10">{denied} {me?.role === "participant" && <Link to={`/hackathon-details/${id}`} className="underline">Go to the hackathon</Link>}</p>
        )}

        {!loading && !denied && (
          <>
            <div className="flex items-center gap-2 mb-3 text-sm">
              <span className="font-semibold text-[#1f3a68]">Show:</span>
              {[["all", "Everything"], ["files", "With files"], ["videos", "Videos"]].map(([k, label]) => (
                <button key={k} onClick={() => setFilter(k)} className={`px-3 py-1 rounded-full border ${filter === k ? "bg-[#5B8FCF] text-white border-[#5B8FCF]" : "bg-white"}`}>{label}</button>
              ))}
            </div>
            {shown.length === 0 && <p className="text-center text-gray-500 py-8">{messages.length ? "Nothing matches this filter." : "The mentor hasn't posted anything yet."}</p>}
            <ul className="space-y-3">
              {shown.map((m) => (
                <li key={m.id} className="rounded-xl border bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs text-gray-500">
                      🧭 <strong className="text-[#1f3a68]">{m.mentorName || m.mentorEmail}</strong> · {fmtWhen(m.publishedAt || m.createdAt)}
                      {!m.published && <span className="ml-2 text-amber-700 font-semibold">draft — upload didn't finish</span>}
                    </p>
                    {(canModerate || (me?.role === "mentor" && m.mentorEmail === (me.email || "").toLowerCase())) && (
                      <button onClick={() => remove(m)} className="text-xs text-red-600 underline">Delete</button>
                    )}
                  </div>
                  {m.text && <p className="mt-2 text-sm whitespace-pre-wrap">{m.text}</p>}
                  {m.attachments.length > 0 && (
                    <ul className="mt-3 grid sm:grid-cols-2 gap-2">
                      {m.attachments.map((a) => (
                        <li key={a.fileId}>
                          <button onClick={() => download(a)} className="w-full text-left flex items-center gap-2 rounded border border-[#5B8FCF]/40 bg-[#f4f8fd] hover:bg-[#e6effa] px-3 py-2 text-sm">
                            <span className="text-xl">{KIND_ICON[a.kind] || "📎"}</span>
                            <span className="flex-1 min-w-0">
                              <span className="block font-semibold truncate">{a.name}</span>
                              <span className="block text-xs text-gray-500">{fmtSize(a.size)}{(isMentor || canModerate) ? ` · ${a.downloads || 0} download${a.downloads === 1 ? "" : "s"}` : ""}</span>
                            </span>
                            <span className="text-[#1f3a68] font-semibold text-xs">⬇ Download</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </div>
  );
}

export default MentorResourcesPage;
