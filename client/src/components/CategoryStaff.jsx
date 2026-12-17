import { Link, useNavigate } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { currentUser } from "@/lib/auth";
import {
  cache, getCategories, getHackathon, isAcceptedJudge, refreshAssignments, refreshCategories, refreshHackathons,
  refreshMentorAssignments, refreshUsers, setStaffCategories, staffInCategory, staffWithoutCategory, isArchived,
} from "@/lib/store";

const lc = (s) => String(s || "").toLowerCase();

function workFor(user) {
  const e = lc(user.email);
  const active = (id) => { const h = getHackathon(id); return h && !isArchived(h); };
  if (user.role === "judge") {
    const rows = cache.assignments.filter((a) => lc(a.judgeEmail) === e);
    return {
      current: rows.filter((a) => isAcceptedJudge(a) && active(a.hackathonId)).map((a) => getHackathon(a.hackathonId).title),
      pending: rows.filter((a) => a.status === "pending").length,
      declined: rows.filter((a) => a.status === "declined").length,
    };
  }
  return { current: cache.mentorAssignments.filter((a) => lc(a.mentorEmail) === e && active(a.hackathonId)).map((a) => getHackathon(a.hackathonId).title), pending: 0, declined: 0 };
}

function PersonRow({ user, canEdit, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(user.categories || []);
  const [err, setErr] = useState("");
  const w = workFor(user);
  const save = async () => {
    if (!draft.length) { setErr("Pick at least one category."); return; }
    try { await setStaffCategories(user.email, draft); setEditing(false); setErr(""); onSaved(); }
    catch (e) { setErr(e.message || "Couldn't save."); }
  };
  return (
    <li className="rounded-lg border bg-white px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold text-[#1f3a68]">
            {user.fullName || user.name}
            {(user.status || "Active") !== "Active" && <span className="ml-2 text-xs text-amber-700">({user.status})</span>}
          </p>
          <p className="text-xs text-gray-600">{user.email}{user.organization ? ` · ${user.organization}` : ""}</p>
          <p className="text-xs mt-1">🏷️ {(user.categories || []).join(", ") || <span className="text-red-600">no category</span>}
            {(user.specializations || []).length > 0 && <span className="text-gray-500"> · expertise: {user.specializations.join(", ")}</span>}
          </p>
          <p className="text-xs text-gray-700 mt-1">
            {w.current.length ? <>Currently on: {w.current.join(", ")}</> : <span className="italic text-gray-500">Not on any active hackathon</span>}
            {w.pending > 0 && <span className="ml-2 text-amber-700">· {w.pending} request{w.pending === 1 ? "" : "s"} waiting</span>}
            {w.declined > 0 && <span className="ml-2 text-red-700">· {w.declined} declined</span>}
          </p>
        </div>
        {canEdit && !editing && <button onClick={() => { setDraft(user.categories || []); setEditing(true); }} className="text-xs text-[#1f3a68] underline font-semibold">Edit categories</button>}
      </div>
      {editing && (
        <div className="mt-2">
          <div className="flex flex-wrap gap-1">
            {getCategories().map((c) => {
              const on = draft.includes(c);
              return (
                <button key={c} type="button" onClick={() => setDraft(on ? draft.filter((x) => x !== c) : [...draft, c])}
                  className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${on ? "bg-[#5B8FCF] text-white border-[#5B8FCF]" : "bg-white text-[#1f3a68] border-[#5B8FCF]"}`}>
                  {on ? "✓ " : ""}{c}
                </button>
              );
            })}
          </div>
          {err && <p role="alert" className="text-xs text-red-600 mt-1">{err}</p>}
          <div className="flex gap-2 mt-2">
            <button onClick={save} className="px-3 py-1 rounded bg-[#1f3a68] text-white text-xs font-semibold">Save</button>
            <button onClick={() => { setEditing(false); setErr(""); }} className="px-3 py-1 rounded border text-xs">Cancel</button>
          </div>
        </div>
      )}
    </li>
  );
}

// View every judge and mentor in a chosen category (dropdown). Admins can also fix categories here.
function CategoryStaffPage() {
  const navigate = useNavigate();
  const me = currentUser();
  const isAdminUser = me?.role === "admin";
  const [ready, setReady] = useState(false);
  const [tick, setTick] = useState(0);
  const [category, setCategory] = useState("");
  const [showInactive, setShowInactive] = useState(false);

  useEffect(() => {
    if (!me) { navigate("/login"); return; }
    if (!["admin", "organizer"].includes(me.role)) { navigate("/"); return; }
    Promise.all([refreshUsers(), refreshCategories(), refreshHackathons(), refreshAssignments(), refreshMentorAssignments()])
      .finally(() => {
        // Organizers start on their first category; admins on the first category overall.
        const first = (me.role === "organizer" && (me.categories || [])[0]) || getCategories()[0] || "";
        setCategory((c) => c || first);
        setReady(true);
      });
  }, []);

  const filter = (list) => list.filter((u) => showInactive || (u.status || "Active") === "Active");
  const judges = useMemo(() => (ready ? filter(staffInCategory(category, "judge")) : []), [ready, category, tick, showInactive]);
  const mentors = useMemo(() => (ready ? filter(staffInCategory(category, "mentor")) : []), [ready, category, tick, showInactive]);
  const orphans = ready ? [...staffWithoutCategory("judge"), ...staffWithoutCategory("mentor")] : [];
  const counts = (c) => `${filter(staffInCategory(c, "judge")).length} judges, ${filter(staffInCategory(c, "mentor")).length} mentors`;

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="dashboard" />
      <header className="bg-[#a8c5e8] px-6 py-4 flex items-center justify-between">
        <h1 className="text-[#1f3a68] text-xl font-bold">Judges &amp; Mentors by Category</h1>
        <Link to={isAdminUser ? "/admin-dashboard" : "/organizer-dashboard"} className="text-[#1f3a68] text-2xl" aria-label="Back">←</Link>
      </header>
      <main className="max-w-5xl mx-auto p-6">
        {!ready && <p className="text-gray-500 text-center py-10">Loading…</p>}
        {ready && (
          <>
            <div className="flex flex-wrap items-end gap-4 mb-6">
              <label className="text-sm font-semibold text-[#1f3a68]">Category
                <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category"
                  className="mt-1 block border border-[#5B8FCF] rounded-md px-3 py-2 font-normal min-w-[260px]">
                  <option value="">All categories</option>
                  {getCategories().map((c) => <option key={c} value={c}>{c} — {counts(c)}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm pb-2">
                <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Include pending / blocked accounts
              </label>
            </div>

            {isAdminUser && orphans.length > 0 && (
              <div role="alert" className="mb-6 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
                ⚠️ {orphans.length} judge/mentor account{orphans.length === 1 ? " has" : "s have"} no category, so {orphans.length === 1 ? "it" : "they"} can't be assigned to any hackathon:{" "}
                {orphans.map((u) => `${u.fullName || u.name} (${u.role})`).join(", ")}. Choose “All categories” to find {orphans.length === 1 ? "it" : "them"} and use “Edit categories”.
              </div>
            )}

            <div className="grid md:grid-cols-2 gap-6">
              {[["⚖️ Judges", judges], ["🧭 Mentors", mentors]].map(([title, list]) => (
                <section key={title}>
                  <h2 className="font-bold text-[#1f3a68] mb-2">{title} <span className="text-sm font-normal text-gray-600">({list.length})</span></h2>
                  {list.length === 0 ? (
                    <p className="text-sm text-gray-500 rounded-lg border border-dashed p-4">
                      No {title.includes("Judges") ? "judges" : "mentors"} {category ? `in ${category}` : "yet"}.
                      {isAdminUser && category ? " Assign some from “All categories” or in Manage Users." : ""}
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {list.map((u) => <PersonRow key={u.email} user={u} canEdit={isAdminUser} onSaved={() => { refreshUsers().finally(() => setTick((t) => t + 1)); }} />)}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default CategoryStaffPage;
