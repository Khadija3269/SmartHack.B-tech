import { TeamsOverview } from "@/components/TeamsOverview";
import { Link, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { ShareButtons } from "@/components/ShareButtons";
import {
  addJudge,
  removeJudge,
  assignMentor,
  announcementsFor,
  deleteAnnouncement,
  deleteHackathon,
  getCategories,
  getHackathon,
  hackathonProblems,
  isArchived,
  judgeEvaluationCount,
  manageableHackathons,
  myCategories,
  publishCategoryAnnouncement,
  setArchived,
  judgesForHackathon,
  mentorForHackathon,
  publishAnnouncement,
  refreshAnnouncements,
  refreshCategories,
  refreshHackathons,
  refreshAssignments,
  refreshEvaluations,
  refreshSubmissions,
  refreshTeams,
  refreshRegistrations,
  refreshMentorAssignments,
  refreshUsers,
  updateHackathon,
  categoriesOf,
  closingDateOf,
  rankedJudgesFor,
  autoAssignJudges,
  specializationsOf,
  judgeRequestsForHackathon,
  eligibleMentorsFor,
  sharedCategoriesWith,
} from "@/lib/store";
import { currentUser, getUsers } from "@/lib/auth";
import { MAX_CATEGORIES, specializationMatches } from "@/lib/validation";
import { StatusBadge } from "@/components/StatusBadge";
import { CloseHackathonButton } from "@/components/CloseHackathonButton";
import { AdLinkFields, AdLinkSummary, EMPTY_AD_LINK, adLinkError } from "@/components/AdCard";

function ManageHackathonsPage() {
  const navigate = useNavigate();
  const me = currentUser();
  const isAdminUser = me?.role === "admin";
  const [view, setView] = useState("active"); // active | archived
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [catAnnounceOpen, setCatAnnounceOpen] = useState(false);
  const [catAnnounce, setCatAnnounce] = useState({ category: "", title: "", message: "", link: EMPTY_AD_LINK });
  const [items, setItems] = useState([]);
  const [judges, setJudges] = useState([]);
  const [mentors, setMentors] = useState([]);
  const [flash, setFlash] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);
  const [editErrors, setEditErrors] = useState([]);
  const [announceOpenId, setAnnounceOpenId] = useState(null);
  const [announceDraft, setAnnounceDraft] = useState({ title: "", message: "", link: EMPTY_AD_LINK });
  const [, forceTick] = useState(0);

  const refresh = () => {
    setItems(manageableHackathons().sort((a, b) => (a.startDate || "").localeCompare(b.startDate || "")));
    const users = getUsers();
    setJudges(users.filter((u) => u.role === "judge").map((u) => ({ email: u.email, fullName: u.fullName })));
    setMentors(users.filter((u) => u.role === "mentor").map((u) => ({ email: u.email, fullName: u.fullName })));
  };

  useEffect(() => {
    if (!me) { navigate("/login"); return; }
    if (!["admin", "organizer"].includes(me.role)) { navigate("/"); return; }
    Promise.all([refreshHackathons(), refreshAssignments(), refreshMentorAssignments(), refreshUsers(), refreshAnnouncements(), refreshCategories(), refreshEvaluations(), refreshSubmissions(), refreshTeams(), refreshRegistrations()])
      .finally(() => { refresh(); forceTick((t) => t + 1); });
  }, []);

  const showFlash = (msg) => {
    setFlash(msg);
    setTimeout(() => setFlash(""), 2500);
  };

  const openEdit = (h) => {
    setEditErrors([]);
    setEditingId(h.id);
    setEditDraft({
      title: h.title || "",
      theme: h.theme || "",
      category: h.category || "",
      categories: categoriesOf(h),
      startDate: h.startDate || "",
      endDate: h.endDate || "",
      submissionDeadline: h.submissionDeadline || "",
      closingDate: h.closingDate || "",
      timeline: (h.timeline && h.timeline.length ? h.timeline : [{ label: "", date: "" }]),
    });
  };
  const cancelEdit = () => { setEditingId(null); setEditDraft(null); setEditErrors([]); };
  const saveEdit = (id) => {
    const patch = {
      ...editDraft,
      categories: [editDraft.category, ...editDraft.categories.filter((c) => c !== editDraft.category)],
      timeline: editDraft.timeline.filter((r) => r.label.trim() || r.date),
    };
    // Legacy hackathons without a closing date keep working until one is picked.
    if (!patch.closingDate && !getHackathon(id)?.closingDate) delete patch.closingDate;
    // Same date / time / clash rules as creating a hackathon (the server checks again).
    const problems = hackathonProblems({ ...getHackathon(id), ...patch }, id);
    if (problems.length) { setEditErrors(problems); return; }
    setEditErrors([]);
    updateHackathon(id, patch)
      .then(() => { setEditingId(null); setEditDraft(null); refresh(); showFlash("Hackathon updated."); })
      .catch((e) => { setEditErrors(e.errors?.length ? e.errors : [e.message || "Could not update the hackathon."]); refresh(); });
  };
  const updateTimelineRow = (i, field, value) => {
    setEditDraft((d) => ({ ...d, timeline: d.timeline.map((r, idx) => idx === i ? { ...r, [field]: value } : r) }));
  };
  const addTimelineRow = () => setEditDraft((d) => ({ ...d, timeline: [...d.timeline, { label: "", date: "" }] }));
  const removeTimelineRow = (i) => setEditDraft((d) => ({ ...d, timeline: d.timeline.filter((_, idx) => idx !== i) }));

  const handlePublish = (hackathonId) => {
    if (!announceDraft.title.trim() || !announceDraft.message.trim()) return false;
    const linkErr = adLinkError(announceDraft.link);
    if (linkErr) { showFlash(linkErr); return false; }
    publishAnnouncement(hackathonId, announceDraft.title.trim(), announceDraft.message.trim(), announceDraft.link)
      .then(() => { forceTick((t) => t + 1); showFlash(announceDraft.link.mode !== "none" ? "Ad published." : "Announcement published."); })
      .catch((e) => showFlash(e.message || "Could not publish announcement."));
    setAnnounceDraft({ title: "", message: "", link: EMPTY_AD_LINK });
    return true;
  };
  const handleCategoryPublish = () => {
    const { category, title, message, link } = catAnnounce;
    if (!category || !title.trim() || !message.trim()) { showFlash("Choose a category and fill in the title and message."); return; }
    const linkErr = adLinkError(link);
    if (linkErr) { showFlash(linkErr); return; }
    publishCategoryAnnouncement(category, title.trim(), message.trim(), link)
      .then((rows) => {
        forceTick((t) => t + 1);
        setCatAnnounceOpen(false);
        setCatAnnounce({ category: "", title: "", message: "", link: EMPTY_AD_LINK });
        showFlash(`Announcement sent to ${rows.length} ${category} hackathon${rows.length === 1 ? "" : "s"}.`);
      })
      .catch((e) => showFlash(e.message || "Could not publish announcement."));
  };
  const handleArchive = (h, archive) => {
    if (archive && !confirm(`Archive "${h.title}"? It will be closed to joining and submissions.`)) return;
    setArchived(h.id, archive)
      .then(() => { refresh(); showFlash(archive ? "Hackathon archived." : "Hackathon restored."); })
      .catch((e) => { refresh(); showFlash(e.message || "Could not update hackathon."); });
    refresh();
  };
  // Deleting never destroys data: the hackathon moves to the Archived tab and can be restored.
  const handleDelete = (h) => {
    if (!confirm(`Delete "${h.title}"?\n\nIt will be moved to the archive (closed to joining and submissions). Its teams, submissions and scores are kept, and you can restore it later.`)) return;
    deleteHackathon(h.id)
      .then(() => { refresh(); showFlash("Hackathon deleted and moved to the archive."); })
      .catch((e) => { refresh(); showFlash(e.message || "Could not delete hackathon."); });
    refresh();
  };
  const handleDeleteAnnouncement = (id) => {
    deleteAnnouncement(id);
    forceTick((t) => t + 1);
    showFlash("Announcement removed.");
  };

  const visible = items.filter(
    (h) => (view === "archived") === isArchived(h) && (categoryFilter === "all" || categoriesOf(h).includes(categoryFilter))
  );
  const handleAutoAssign = (h) => {
    autoAssignJudges(h.id, 3)
      .then((out) => { refresh(); forceTick((t) => t + 1); showFlash(out.message + (out.assigned?.length ? ` (${out.assigned.map((a) => a.name).join(", ")})` : "")); })
      .catch((e) => showFlash(e.message || "Could not auto-assign judges."));
  };

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="dashboard" />
      <header className="bg-[#a8c5e8] px-6 py-4 flex items-center justify-between">
        <h1 className="text-[#1f3a68] text-xl font-bold">Manage Hackathons</h1>
        <Link to={isAdminUser ? "/admin-dashboard" : "/organizer-dashboard"} className="text-[#1f3a68] text-2xl">←</Link>
      </header>

      <main className="max-w-4xl mx-auto p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="flex-1 h-px bg-[#1f3a68]" />
          <h2 className="text-xl font-bold">List of Hackathons</h2>
          <div className="flex-1 h-px bg-[#1f3a68]" />
        </div>

        {flash && (
          <div className="mb-4 rounded-md bg-green-100 border border-green-300 text-green-800 px-4 py-2 text-sm font-semibold">
            {flash}
          </div>
        )}

        {(judges.length === 0 || mentors.length === 0) && (
          <div className="mb-4 rounded-md bg-yellow-50 border border-yellow-300 text-yellow-800 px-4 py-2 text-sm">
            {judges.length === 0 && <>No <strong>Judge</strong> accounts exist yet. </>}
            {mentors.length === 0 && <>No <strong>Mentor</strong> accounts exist yet. </>}
            Register users with those roles first, then come back to assign them.
          </div>
        )}

        {/* Organizer scope notice */}
        {!isAdminUser && (
          <div className="mb-4 rounded-md bg-blue-50 border border-blue-200 text-[#1f3a68] px-4 py-2 text-sm">
            You manage: {myCategories().length ? <strong>{myCategories().join(", ")}</strong> : <em>no categories assigned yet — ask an admin.</em>}
          </div>
        )}

        {/* Filters */}
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-md overflow-hidden border border-[#5B8FCF]">
            {[["active", "Active"], ["archived", "Archived"]].map(([k, label]) => (
              <button key={k} onClick={() => setView(k)}
                className={`px-4 py-1.5 text-sm font-semibold ${view === k ? "bg-[#5B8FCF] text-white" : "bg-white text-[#1f3a68]"}`}>
                {label} ({items.filter((h) => (k === "archived") === isArchived(h)).length})
              </button>
            ))}
          </div>
          <label htmlFor="mh-category" className="text-[#1f3a68] font-semibold text-sm">Category:</label>
          <select id="mh-category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}
            className="border border-[#5B8FCF] rounded-md px-3 py-1.5 bg-white text-[#1f3a68] text-sm font-medium">
            <option value="all">All {isAdminUser ? "" : "my "}categories</option>
            {(isAdminUser ? getCategories() : myCategories()).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button onClick={() => setCatAnnounceOpen((o) => !o)}
            className="ml-auto bg-[#1f3a68] text-white rounded px-3 py-1.5 text-sm font-semibold">
            📣 Announce / advertise to a category
          </button>
        </div>

        {catAnnounceOpen && (
          <div className="mb-5 bg-white border border-[#5B8FCF] rounded-lg p-4 space-y-2">
            <p className="text-sm font-bold text-[#1f3a68]">Announce or advertise on every active hackathon in a category</p>
            <select value={catAnnounce.category} onChange={(e) => setCatAnnounce({ ...catAnnounce, category: e.target.value })}
              className="border rounded px-2 py-1 text-sm w-full">
              <option value="">— choose category —</option>
              {(isAdminUser ? getCategories() : myCategories()).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input className="border rounded px-2 py-1 text-sm w-full" placeholder="Announcement title"
              value={catAnnounce.title} onChange={(e) => setCatAnnounce({ ...catAnnounce, title: e.target.value })} />
            <textarea className="border rounded px-2 py-1 text-sm w-full" rows={2} placeholder="Message"
              value={catAnnounce.message} onChange={(e) => setCatAnnounce({ ...catAnnounce, message: e.target.value })} />
            <AdLinkFields value={catAnnounce.link} onChange={(link) => setCatAnnounce({ ...catAnnounce, link })} />
            <div className="flex gap-2 justify-end">
              <button onClick={() => setCatAnnounceOpen(false)} className="text-sm px-3 py-1 rounded border">Cancel</button>
              <button onClick={handleCategoryPublish} className="text-sm px-3 py-1 rounded bg-[#5B8FCF] text-white font-semibold">Publish to category</button>
            </div>
          </div>
        )}

        {visible.length === 0 && (
          <p className="text-center text-gray-500 py-10">
            {items.length === 0 ? "No hackathons in your scope yet." : `No ${view} hackathons match your filters.`}
          </p>
        )}

        <div className="space-y-4">
          {visible.map((h) => {
            const archived = isArchived(h);
            const assignedEmails = (judgesForHackathon(h.id) || []).map((e) => e.toLowerCase());
            const assignedJudges = judges.filter((j) => assignedEmails.includes(j.email.toLowerCase()));
            const assignedMentorEmail = mentorForHackathon(h.id) || "";
            const assignedMentor = mentors.find((m) => m.email.toLowerCase() === assignedMentorEmail.toLowerCase());
            return (
              <div key={h.id} className="bg-[#cfe0f3] rounded-xl p-5 grid grid-cols-[1fr_240px] gap-5 items-center">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    {(categoriesOf(h).length ? categoriesOf(h) : ["Uncategorized"]).map((c) => (
                      <span key={c} className="bg-[#1f3a68] text-white text-xs font-semibold rounded-full px-2.5 py-0.5">{c}</span>
                    ))}
                    <StatusBadge hackathon={h} />
                    {archived && h.archivedReason !== "closed" && h.archivedReason !== "ended" && (
                      <span className={`${h.archivedReason === "deleted" ? "bg-red-600" : "bg-gray-500"} text-white text-xs font-semibold rounded-full px-2.5 py-0.5`}>
                        {h.archivedReason === "deleted" ? "Deleted" : "Archived"}
                      </span>
                    )}
                    {archived && h.archivedAt && (
                      <span className="text-xs text-gray-600">
                        {h.archivedReason === "deleted" ? "deleted" : h.archivedReason === "closed" ? "closed" : "archived"} {new Date(h.closedAt || h.archivedAt).toLocaleDateString()}{(h.closedBy || h.archivedBy) ? ` by ${h.closedBy || h.archivedBy}` : ""}
                      </span>
                    )}
                  </div>
                  <h3 className="font-bold mb-2">{h.title}</h3>
                  <p className="text-sm text-gray-800 mb-2">{h.description}</p>
                  <p className="text-xs text-gray-700">{h.startDate} → {h.endDate} • {h.location}</p>
                  {h.submissionDeadline && (
                    <p className="text-xs text-gray-700 mt-1">
                      <span className="font-semibold">Submission deadline:</span> {h.submissionDeadline}
                    </p>
                  )}
                  <p className="text-xs text-gray-700 mt-1">
                    <span className="font-semibold">Closing date:</span>{" "}
                    {h.closingDate || <span className="italic">not set (uses the end date, {closingDateOf(h)})</span>}
                    {h.closed && <span className="ml-1 text-purple-700 font-semibold">· closed, certificates issued</span>}
                  </p>
                  {h.timeline?.length > 0 && (
                    <ul className="text-xs text-gray-700 mt-1 list-disc list-inside">
                      {h.timeline.map((t, i) => (
                        <li key={i}>{t.label} — {t.date}</li>
                      ))}
                    </ul>
                  )}

                  <div className="mt-2">
                    <p className="text-xs font-semibold mb-1">📢 Share this hackathon</p>
                    <ShareButtons
                      text={`🚀 Join "${h.title}"! Theme: ${h.theme || "open"}. ${h.startDate} → ${h.endDate} at ${h.location}.`}
                      url={`${window.location.origin}/hackathon-details/${h.id}`}
                    />
                  </div>
                  <p className="text-xs mt-2">
                    <span className="font-semibold">Judges (accepted):</span>{" "}
                    {assignedJudges.length ? (
                      <span className="text-green-700 font-semibold">{assignedJudges.map((j) => j.fullName).join(", ")}</span>
                    ) : (
                      <span className="italic text-gray-600">none yet</span>
                    )}
                  </p>
                  <TeamsOverview hackathon={h} />
                  <p className="text-xs mt-1">
                    <span className="font-semibold">Assigned mentor:</span>{" "}
                    {assignedMentor ? (
                      <span className="text-green-700 font-semibold">{assignedMentor.fullName} ({assignedMentor.email})</span>
                    ) : (
                      <span className="italic text-gray-600">none</span>
                    )}
                  </p>

                  {editingId === h.id && editDraft && (
                    <div className="mt-3 bg-white rounded-lg p-4 space-y-3 border border-[#5B8FCF]">
                      <div className="grid grid-cols-2 gap-2">
                        <input className="border rounded px-2 py-1 text-sm" placeholder="Title" value={editDraft.title}
                          onChange={(e) => setEditDraft({ ...editDraft, title: e.target.value })} />
                        <input className="border rounded px-2 py-1 text-sm" placeholder="Theme" value={editDraft.theme}
                          onChange={(e) => setEditDraft({ ...editDraft, theme: e.target.value })} />
                        <label className="text-xs font-semibold self-center col-span-2">Main category
                          <select className="border rounded px-2 py-1 text-sm w-full" value={editDraft.category}
                            onChange={(e) => setEditDraft({ ...editDraft, category: e.target.value })}>
                            {(isAdminUser ? getCategories() : myCategories()).map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </label>
                        <div className="col-span-2 text-xs">
                          <span className="font-semibold">Also in (up to {MAX_CATEGORIES} in total):</span>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {(isAdminUser ? getCategories() : myCategories()).filter((c) => c !== editDraft.category).map((c) => {
                              const on = editDraft.categories.includes(c);
                              const full = !on && new Set([editDraft.category, ...editDraft.categories]).size >= MAX_CATEGORIES;
                              return (
                                <button type="button" key={c} disabled={full}
                                  onClick={() => setEditDraft({ ...editDraft, categories: on ? editDraft.categories.filter((x) => x !== c) : [...editDraft.categories, c] })}
                                  className={`px-2 py-0.5 rounded-full border ${on ? "bg-[#5B8FCF] text-white border-[#5B8FCF]" : "bg-white"} disabled:opacity-40`}>
                                  {on ? "✓ " : ""}{c}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <label className="text-xs font-semibold self-center">Start
                          <input type="date" className="border rounded px-2 py-1 text-sm w-full" value={editDraft.startDate}
                            onChange={(e) => setEditDraft({ ...editDraft, startDate: e.target.value })} />
                        </label>
                        <label className="text-xs font-semibold self-center">End
                          <input type="date" min={editDraft.startDate || undefined} className="border rounded px-2 py-1 text-sm w-full" value={editDraft.endDate}
                            onChange={(e) => setEditDraft({ ...editDraft, endDate: e.target.value })} />
                        </label>
                      </div>
                      <label className="text-xs font-semibold block">Submission deadline
                        <input type="date" min={editDraft.startDate || undefined} max={editDraft.endDate || undefined} className="border rounded px-2 py-1 text-sm w-full" value={editDraft.submissionDeadline}
                          onChange={(e) => setEditDraft({ ...editDraft, submissionDeadline: e.target.value })} />
                      </label>
                      <label className="text-xs font-semibold block">Closing date (when admins are asked to close it and issue certificates)
                        <input type="date" min={editDraft.endDate || undefined} className="border rounded px-2 py-1 text-sm w-full" value={editDraft.closingDate}
                          onChange={(e) => setEditDraft({ ...editDraft, closingDate: e.target.value })} />
                      </label>
                      <div>
                        <label className="text-xs font-semibold block mb-1">Timeline</label>
                        <div className="space-y-1">
                          {editDraft.timeline.map((row, i) => (
                            <div key={i} className="flex gap-1 items-center">
                              <input className="border rounded px-2 py-1 text-xs flex-1" placeholder="Milestone" value={row.label}
                                onChange={(e) => updateTimelineRow(i, "label", e.target.value)} />
                              <input type="datetime-local" className="border rounded px-2 py-1 text-xs" value={row.date}
                                onChange={(e) => updateTimelineRow(i, "date", e.target.value)} />
                              <button onClick={() => removeTimelineRow(i)} className="text-red-500 font-bold px-1">×</button>
                            </div>
                          ))}
                        </div>
                        <button onClick={addTimelineRow} className="text-xs font-semibold text-[#5B8FCF] hover:underline mt-1">
                          + Add milestone
                        </button>
                      </div>
                      {editErrors.length > 0 && (
                        <div role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
                          <ul className="list-disc list-inside space-y-0.5">{editErrors.map((m, i) => <li key={i}>{m}</li>)}</ul>
                        </div>
                      )}
                      <div className="flex gap-2 justify-end">
                        <button onClick={cancelEdit} className="text-sm px-3 py-1 rounded border">Cancel</button>
                        <button onClick={() => saveEdit(h.id)} className="text-sm px-3 py-1 rounded bg-[#5B8FCF] text-white font-semibold">Save</button>
                      </div>
                    </div>
                  )}

                  <div className="mt-3 bg-white rounded-lg p-4 border">
                    <p className="text-xs font-bold mb-2">📣 Ads &amp; announcements</p>
                    {announcementsFor(h.id).map((a) => (
                      <div key={a.id} className="bg-green-50 border border-green-200 rounded px-2 py-1.5 mb-1 text-xs">
                        <div className="flex items-start justify-between">
                          <div>
                            <span className="font-semibold">{a.title}</span> — {a.message}
                            <AdLinkSummary ad={a} />
                          </div>
                          <button onClick={() => handleDeleteAnnouncement(a.id)} className="text-red-600 font-bold ml-2 shrink-0">×</button>
                        </div>
                        <div className="mt-1.5">
                          <ShareButtons
                            text={`📣 ${a.title} — ${a.message} (${h.title})`}
                            url={`${window.location.origin}/hackathon-details/${h.id}`}
                          />
                        </div>
                      </div>
                    ))}
                    {announceOpenId === h.id ? (
                      <div className="space-y-1 mt-1">
                        <input className="border rounded px-2 py-1 text-xs w-full" placeholder="Announcement title"
                          value={announceDraft.title} onChange={(e) => setAnnounceDraft({ ...announceDraft, title: e.target.value })} />
                        <textarea className="border rounded px-2 py-1 text-xs w-full" rows={2} placeholder="Message"
                          value={announceDraft.message} onChange={(e) => setAnnounceDraft({ ...announceDraft, message: e.target.value })} />
                        <AdLinkFields size="xs" excludeId={h.id} value={announceDraft.link} onChange={(link) => setAnnounceDraft({ ...announceDraft, link })} />
                        <div className="flex gap-2 justify-end">
                          <button onClick={() => { setAnnounceOpenId(null); setAnnounceDraft({ title: "", message: "", link: EMPTY_AD_LINK }); }} className="text-xs px-2 py-1 rounded border">Cancel</button>
                          <button onClick={() => { if (handlePublish(h.id)) setAnnounceOpenId(null); }} className="text-xs px-2 py-1 rounded bg-[#5B8FCF] text-white font-semibold">Publish</button>
                        </div>
                      </div>
                    ) : archived ? (
                      <p className="text-xs text-gray-500 italic">Announcements are closed for archived hackathons.</p>
                    ) : (
                      <button onClick={() => setAnnounceOpenId(h.id)} className="text-xs font-semibold text-[#5B8FCF] hover:underline">
                        + New announcement / ad
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-col gap-2 items-end">
                  {isAdminUser && (
                    <CloseHackathonButton hackathon={h} className="w-32 py-1.5 text-sm" onClosed={() => { refresh(); forceTick((t) => t + 1); }} />
                  )}
                  {h.closed ? (
                    <p className="text-xs text-purple-800 bg-purple-50 border border-purple-200 rounded px-2 py-1 w-full text-center">
                      🔒 Closed — locked for good. Certificates were issued.
                    </p>
                  ) : (<>
                  <button
                    onClick={() => openEdit(h)}
                    className="bg-[#5B8FCF] text-white rounded w-32 py-1.5 font-semibold"
                  >Edit</button>
                  <button
                    onClick={() => handleArchive(h, !archived)}
                    className="bg-gray-600 text-white rounded w-32 py-1.5 font-semibold"
                    title={archived && h.endDate && h.endDate < new Date().toLocaleDateString("en-CA") ? "Ended — extend the end date (Edit) to re-open" : ""}
                  >{archived ? "Restore" : "Archive"}</button>
                  {!archived && (
                    <button
                      onClick={() => handleDelete(h)}
                      className="bg-red-600 text-white rounded w-32 py-1.5 font-semibold"
                      title="Moves the hackathon to the archive — nothing is permanently erased"
                    >Delete</button>
                  )}
                  </>)}
                  <div className="flex flex-col gap-1 mt-1 w-full">
                    <label className="text-xs font-semibold">Request judges <span className="font-normal">(judges in {categoriesOf(h).join(", ") || "its categories"} only)</span>:</label>
                    {(() => {
                      const requests = judgeRequestsForHackathon(h.id);
                      const statusOf_ = (email) => requests.find((a) => (a.judgeEmail || "").toLowerCase() === email.toLowerCase())?.status;
                      const options = rankedJudgesFor(h.id).filter((r) => { const st = statusOf_(r.user.email); return !st || st === "declined"; });
                      const nameOf = (email) => judges.find((j) => j.email.toLowerCase() === (email || "").toLowerCase())?.fullName || email;
                      const ask = (email) => {
                        addJudge(h.id, email)
                          .then(() => { refresh(); forceTick((t) => t + 1); showFlash(`Judging request sent to ${nameOf(email)} for "${h.title}". They'll be notified to accept or decline.`); })
                          .catch((e) => { refresh(); forceTick((t) => t + 1); showFlash(e.message || "Could not send the request."); });
                        refresh();
                      };
                      const remove = (a, verb) => {
                        removeJudge(h.id, a.judgeEmail)
                          .then(() => { refresh(); forceTick((t) => t + 1); showFlash(`${verb} ${nameOf(a.judgeEmail)} for "${h.title}".`); })
                          .catch((e) => { refresh(); showFlash(e.message || "Could not update the judge."); });
                        refresh();
                      };
                      return (
                        <>
                          <select
                            value=""
                            onChange={(e) => e.target.value && ask(e.target.value)}
                            disabled={!options.length || archived}
                            className="border border-gray-400 rounded px-2 py-1 text-xs bg-white w-full disabled:opacity-50"
                            aria-label={`Request a judge for ${h.title}`}
                          >
                            <option value="">{options.length ? "— send a request to a judge —" : "— no available judges in this category —"}</option>
                            {options.map((r) => (
                              <option key={r.user.email} value={r.user.email.toLowerCase()}>
                                {r.user.fullName} — {r.categories.join(", ")}{r.matches.length ? ` · ★ ${r.matches.join(", ")}` : ""} · {r.load} active{statusOf_(r.user.email) === "declined" ? " · declined before (ask again)" : ""}
                              </option>
                            ))}
                          </select>
                          {!options.length && !archived && (
                            <p className="text-[11px] text-gray-600">
                              No other active judges are assigned to {categoriesOf(h).join(", ")}. {isAdminUser ? <>Assign judges to it in <Link to="/manage-users" className="underline">Manage Users</Link>.</> : "Ask an admin to assign judges to this category."}
                            </p>
                          )}
                          {!archived && options.length > 0 && (
                            <button onClick={() => handleAutoAssign(h)} className="text-xs font-semibold text-[#1f3a68] underline text-left"
                              title="Sends requests to up to 3 active judges in this hackathon's categories, preferring those with fewer assignments">
                              ⚡ Send requests automatically
                            </button>
                          )}
                          {requests.length > 0 && (
                            <ul className="mt-1 space-y-1">
                              {requests.map((a) => {
                                const scored = judgeEvaluationCount(a.judgeEmail, h.id);
                                const st = a.status || "accepted";
                                return (
                                  <li key={a.id} className="bg-white rounded px-2 py-1 text-xs">
                                    <div className="flex items-center justify-between gap-1">
                                      <span>
                                        {nameOf(a.judgeEmail)}{" "}
                                        {st === "accepted" && <span className="text-green-700 font-semibold">✅ accepted</span>}
                                        {st === "pending" && <span className="text-amber-700 font-semibold">⏳ awaiting answer</span>}
                                        {st === "declined" && <span className="text-red-700 font-semibold">❌ declined</span>}
                                        {scored > 0 && <span className="ml-1 text-green-700">· scored {scored}</span>}
                                      </span>
                                      {scored > 0 ? (
                                        <span className="text-gray-400 cursor-not-allowed" title="This judge has already evaluated projects here, so they can't be removed." aria-label="Can't remove: judge has already evaluated">🔒</span>
                                      ) : (
                                        <span className="flex items-center gap-2">
                                          {st === "declined" && !archived && (
                                            <button onClick={() => ask(a.judgeEmail)} className="text-[#1f3a68] underline">Ask again</button>
                                          )}
                                          <button onClick={() => remove(a, st === "pending" ? "Cancelled the request to" : "Removed")}
                                            className="text-red-600 font-bold" title={st === "pending" ? "Cancel request" : "Remove"}
                                            aria-label={st === "pending" ? `Cancel request to ${nameOf(a.judgeEmail)}` : `Remove ${nameOf(a.judgeEmail)}`}>×</button>
                                        </span>
                                      )}
                                    </div>
                                    {st === "declined" && a.declineReason && <p className="text-red-800 mt-0.5">Reason: “{a.declineReason}”</p>}
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </>
                      );
                    })()}
                  </div>
                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-xs font-semibold">Assign mentor:</label>
                    <select
                      value={assignedMentorEmail.toLowerCase()}
                      onChange={(e) => {
                        const value = e.target.value;
                        const picked = mentors.find((m) => m.email.toLowerCase() === value);
                        assignMentor(h.id, value)
                          .then(() => { refresh(); forceTick((t) => t + 1); })
                          .catch((err) => { refresh(); forceTick((t) => t + 1); showFlash(err.message || "Could not assign the mentor."); });
                        refresh();
                        showFlash(value
                            ? `Assigned ${picked?.fullName || value} for "${h.title}".`
                            : `Cleared mentor for "${h.title}".`, );
                      }}
                      disabled={archived}
                      className="border border-gray-400 rounded px-2 py-1 text-xs bg-white w-full disabled:opacity-50"
                      aria-label={`Assign a mentor for ${h.title}`}
                    >
                      <option value="">— none —</option>
                      {assignedMentor && !eligibleMentorsFor(h.id).some((m) => m.email.toLowerCase() === assignedMentorEmail.toLowerCase()) && (
                        <option value={assignedMentorEmail.toLowerCase()}>{assignedMentor.fullName} (outside this category)</option>
                      )}
                      {eligibleMentorsFor(h.id).map((m) => {
                        const match = specializationMatches(specializationsOf(m.email), h);
                        return (
                          <option key={m.email} value={m.email.toLowerCase()}>
                            {m.fullName} — {sharedCategoriesWith(m, h).join(", ")}{match.length ? ` · ★ ${match.join(", ")}` : ""}
                          </option>
                        );
                      })}
                    </select>
                    {!eligibleMentorsFor(h.id).length && !archived && (
                      <p className="text-[11px] text-gray-600">No active mentors are assigned to {categoriesOf(h).join(", ")} yet.</p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}


export default ManageHackathonsPage;
