import { useState } from "react";
import { currentUser } from "@/lib/auth";
import {
  cache, evaluationCountForSubmission, managerAddMember, managerDisbandTeam, managerRemoveMember,
  managerUpdateTeam, refreshTeams, teamLimits, teamLockReason, teamsForHackathon,
} from "@/lib/store";
import { teamSizeProblem } from "@/lib/validation";

const nameOf = (email) => {
  const u = cache.users.find((x) => (x.email || "").toLowerCase() === (email || "").toLowerCase());
  return u?.fullName || u?.name || email;
};

// A hackathon's teams for organizers and admins: who is on each team, whether it meets the
// size rules and where its project stands. Organizers/admins can also manage the teams —
// rename, open/close, add or remove members, change the leader, or disband.
export function TeamsOverview({ hackathon }) {
  const me = currentUser();
  const canManage = me?.role === "admin" || me?.role === "organizer";
  const [, tick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ type: "", text: "" });
  const [addPick, setAddPick] = useState({}); // teamId -> email chosen in the "add member" dropdown

  const teams = teamsForHackathon(hackathon.id);
  const limits = teamLimits(hackathon.id);
  const registered = cache.registrations.filter((r) => r.hackathonId === hackathon.id);
  const inTeam = new Set(teams.flatMap((t) => t.members));
  const unteamed = registered.map((r) => (r.participantEmail || "").toLowerCase()).filter((e) => !inTeam.has(e));
  const solo = unteamed.length;

  const run = async (fn, okText = "") => {
    setBusy(true);
    setMsg({ type: "", text: "" });
    try {
      await fn();
      if (okText) setMsg({ type: "ok", text: okText });
    } catch (e) {
      setMsg({ type: "error", text: e.message || "Something went wrong." });
      try { await refreshTeams(); } catch { /* ignore */ }
    } finally {
      setBusy(false);
      tick((n) => n + 1);
    }
  };

  return (
    <details className="mt-2 text-xs" data-testid={`teams-${hackathon.id}`}>
      <summary className="cursor-pointer font-semibold">
        Teams ({teams.length}) · {registered.length} participant{registered.length === 1 ? "" : "s"} · team size {limits.min}–{limits.max}
      </summary>
      {msg.text && (
        <p role={msg.type === "error" ? "alert" : "status"} className={`mt-1 rounded border px-2 py-1 ${msg.type === "error" ? "bg-red-50 border-red-300 text-red-700" : "bg-green-50 border-green-300 text-green-700"}`}>
          {msg.text}
        </p>
      )}
      {teams.length === 0 ? (
        <p className="italic text-gray-600 mt-1">No teams yet. {solo > 0 && `${solo} participant${solo === 1 ? " is" : "s are"} not on a team.`}</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {teams.map((t) => {
            const problem = teamSizeProblem(t.members.length, limits);
            const sub = cache.submissions.find((s) => s.teamId === t.id);
            const judged = sub ? evaluationCountForSubmission(sub.id) : 0;
            const lock = canManage ? teamLockReason(t) : null;
            const editable = canManage && !lock;
            const full = t.members.length >= limits.max;
            const pick = addPick[t.id] || "";
            return (
              <li key={t.id} className="bg-white border rounded px-2 py-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <strong>{t.name}</strong>
                  <span className="text-gray-500">{t.members.length}/{limits.max} members</span>
                  <span className={problem ? "text-amber-700" : "text-green-700"} title={problem || ""}>
                    {problem ? "⚠ size not valid" : "✓ valid size"}
                  </span>
                  <span className="ml-auto text-gray-600">
                    {sub ? `Project: ${sub.projectTitle}${judged ? ` · judged by ${judged}` : " · awaiting judges"}` : "No project yet"}
                  </span>
                </div>

                {!canManage ? (
                  <div className="text-gray-600">
                    {t.members.map((m) => `${nameOf(m)}${m === t.leaderEmail ? " ⭐" : ""}`).join(", ")}
                  </div>
                ) : (
                  <div className="mt-1 space-y-1">
                    {lock && <p className="bg-gray-100 border rounded px-2 py-1 text-gray-700">🔒 {lock}</p>}
                    <ul className="divide-y border rounded">
                      {t.members.map((m) => (
                        <li key={m} className="flex flex-wrap items-center gap-2 px-2 py-1">
                          <span>{nameOf(m)} {m === t.leaderEmail && <span title="Team leader">⭐</span>} <span className="text-gray-500">{m}</span></span>
                          {editable && (
                            <span className="ml-auto flex gap-3">
                              {m !== t.leaderEmail && (
                                <button type="button" disabled={busy} className="text-[#1f3a68] font-semibold hover:underline disabled:opacity-50"
                                  onClick={() => run(() => managerUpdateTeam(t.id, { leaderEmail: m }), `${nameOf(m)} is now the leader of ${t.name}.`)}>
                                  Make leader
                                </button>
                              )}
                              <button type="button" disabled={busy} className="text-red-600 font-semibold hover:underline disabled:opacity-50"
                                onClick={() => confirm(`Remove ${nameOf(m)} from ${t.name}?`) && run(() => managerRemoveMember(t.id, m), `${nameOf(m)} was removed from ${t.name}.`)}>
                                Remove
                              </button>
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>

                    {editable && (
                      <div className="flex flex-wrap items-center gap-2">
                        <select aria-label={`Add a member to ${t.name}`} value={pick} disabled={busy || full}
                          onChange={(e) => setAddPick({ ...addPick, [t.id]: e.target.value })}
                          className="border rounded px-2 py-1 bg-gray-50 max-w-[14rem]">
                          <option value="">{full ? "Team is full" : unteamed.length ? "Add a participant…" : "No participants without a team"}</option>
                          {unteamed.map((e) => <option key={e} value={e}>{nameOf(e)} ({e})</option>)}
                        </select>
                        <button type="button" disabled={busy || full || !pick} className="bg-[#5B8FCF] text-white font-semibold rounded px-2 py-1 disabled:opacity-40"
                          onClick={() => run(async () => { await managerAddMember(t.id, pick); setAddPick((p) => ({ ...p, [t.id]: "" })); }, `${nameOf(pick)} was added to ${t.name}.`)}>
                          Add
                        </button>
                        <label className="flex items-center gap-1 text-gray-700">
                          <input type="checkbox" checked={!!t.isOpen} disabled={busy}
                            onChange={(e) => run(() => managerUpdateTeam(t.id, { isOpen: e.target.checked }))} />
                          Open to join
                        </label>
                        <span className="ml-auto flex gap-3">
                          <button type="button" disabled={busy} className="text-[#1f3a68] font-semibold hover:underline disabled:opacity-50"
                            onClick={() => { const n = prompt("New team name", t.name); if (n && n.trim() && n.trim() !== t.name) run(() => managerUpdateTeam(t.id, { name: n.trim() }), "Team renamed."); }}>
                            Rename
                          </button>
                          {!sub && (
                            <button type="button" disabled={busy} className="text-red-600 font-semibold hover:underline disabled:opacity-50"
                              onClick={() => confirm(`Disband "${t.name}" for everyone?`) && run(() => managerDisbandTeam(t.id), `${t.name} was disbanded.`)}>
                              Disband
                            </button>
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {teams.length > 0 && solo > 0 && <p className="text-gray-600 mt-1">{solo} registered participant{solo === 1 ? " is" : "s are"} not on a team yet.</p>}
    </details>
  );
}
