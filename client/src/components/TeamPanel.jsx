import { useEffect, useState } from "react";
import { currentUser } from "@/lib/auth";
import {
  cache,
  cancelTeamInvite,
  createTeam,
  disbandTeam,
  getHackathon,
  inviteToTeam,
  invitesForMe,
  invitesSentBy,
  isArchived,
  isJoined,
  joinTeam,
  leaveTeam,
  myTeamFor,
  OVERLAP_WARNING,
  refreshRegistrations,
  refreshSubmissions,
  refreshEvaluations,
  refreshTeamInvites,
  refreshTeams,
  refreshUsers,
  removeTeamMember,
  respondToInvite,
  setTeamOpen,
  teamLimits,
  teamLockReason,
  teamStatus,
  teamsForHackathon,
} from "@/lib/store";

const nameOf = (email) => {
  const u = cache.users.find((x) => (x.email || "").toLowerCase() === (email || "").toLowerCase());
  return u?.fullName || u?.name || email;
};

// Invites addressed to me. With a hackathonId it lists only that hackathon's invites;
// without one (participant dashboard) it lists them all.
export function TeamInvitations({ hackathonId, onChange }) {
  const [, tick] = useState(0);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState({ type: "", text: "" });
  const invites = invitesForMe().filter((i) => !hackathonId || i.hackathonId === hackathonId);
  if (!invites.length) return null;

  const respond = async (inv, accept) => {
    setBusy(inv.id);
    setMsg({ type: "", text: "" });
    try {
      let res;
      try {
        res = await respondToInvite(inv.id, accept);
      } catch (e) {
        // Accepting registers you for the hackathon; if it overlaps another one, warn and let them decide.
        if (!(accept && e.code === "overlap" && window.confirm(OVERLAP_WARNING))) throw e;
        res = await respondToInvite(inv.id, accept, { confirmOverlap: true });
      }
      if (accept) setMsg({ type: "ok", text: res?.registered ? "You're on the team — and registered for the hackathon." : "You're on the team." });
      onChange?.();
    } catch (e) {
      setMsg({ type: "error", text: e.message });
      await Promise.all([refreshTeamInvites(), refreshTeams()]);
    } finally {
      setBusy("");
      tick((n) => n + 1);
    }
  };

  return (
    <div className="rounded-lg border border-[#5B8FCF] bg-[#5B8FCF]/10 p-3 mb-3">
      <p className="text-sm font-bold text-[#1f3a68] mb-2">📨 Team invitations</p>
      <ul className="space-y-2">
        {invites.map((inv) => {
          const team = cache.teams.find((t) => t.id === inv.teamId);
          const h = getHackathon(inv.hackathonId);
          return (
            <li key={inv.id} className="flex items-center justify-between gap-3 bg-white rounded-md px-3 py-2 text-sm">
              <span>
                <strong>{nameOf(inv.invitedBy)}</strong> invited you to <strong>{team?.name || "a team"}</strong>
                {h ? <> for <em>{h.title}</em></> : null}
                {!isJoined(inv.hackathonId) && <span className="block text-xs text-gray-500">Accepting also registers you for this hackathon.</span>}
              </span>
              <span className="flex gap-2 shrink-0">
                <button disabled={busy === inv.id} onClick={() => respond(inv, true)} className="bg-[#5B8FCF] text-white text-xs font-semibold rounded px-3 py-1.5 disabled:opacity-50">Accept</button>
                <button disabled={busy === inv.id} onClick={() => respond(inv, false)} className="border text-xs font-semibold rounded px-3 py-1.5 disabled:opacity-50">Decline</button>
              </span>
            </li>
          );
        })}
      </ul>
      {msg.text && <p className={`text-xs mt-2 ${msg.type === "error" ? "text-red-600" : "text-green-700"}`}>{msg.text}</p>}
    </div>
  );
}

export function TeamPanel({ hackathon }) {
  const user = currentUser();
  const isParticipant = user?.role === "participant";
  const [, tick] = useState(0);
  const rerender = () => tick((n) => n + 1);
  const [ready, setReady] = useState(false);
  const [teamName, setTeamName] = useState("");
  const [openTeam, setOpenTeam] = useState(true);
  const [inviteEmail, setInviteEmail] = useState("");
  const [msg, setMsg] = useState({ type: "", text: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isParticipant) { setReady(true); return; }
    Promise.all([refreshTeams(), refreshTeamInvites(), refreshRegistrations(), refreshUsers(), refreshSubmissions(), refreshEvaluations()])
      .finally(() => setReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hackathon.id]);

  if (!isParticipant || isArchived(hackathon)) return null;
  const joined = isJoined(hackathon.id);
  const incoming = invitesForMe().filter((i) => i.hackathonId === hackathon.id);
  if (!joined && !incoming.length) return null; // join the hackathon first (or accept an invite, which joins you)

  const limits = teamLimits(hackathon.id);
  const team = myTeamFor(hackathon.id);
  const lock = teamLockReason(team);
  const isLeader = !!team && team.leaderEmail === user.email.toLowerCase();
  const status = teamStatus(hackathon.id);
  const sent = team ? invitesSentBy(team.id) : [];
  const otherTeams = teamsForHackathon(hackathon.id).filter((t) => !team || t.id !== team.id);
  const hasSubmission = !!team && cache.submissions.some((s) => s.teamId === team.id);

  const run = async (fn, okText = "") => {
    setBusy(true);
    setMsg({ type: "", text: "" });
    try {
      await fn();
      if (okText) setMsg({ type: "ok", text: okText });
    } catch (e) {
      setMsg({ type: "error", text: e.message || "Something went wrong." });
      await Promise.all([refreshTeams(), refreshTeamInvites()]);
    } finally {
      setBusy(false);
      rerender();
    }
  };

  const handleCreate = (e) => {
    e.preventDefault();
    if (teamName.trim().length < 2) return setMsg({ type: "error", text: "Give your team a name (at least 2 characters)." });
    run(async () => { await createTeam(hackathon.id, teamName.trim(), openTeam); setTeamName(""); }, "Team created — invite teammates by email below.");
  };
  const handleInvite = (e) => {
    e.preventDefault();
    const email = inviteEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setMsg({ type: "error", text: "Enter a valid email address." });
    run(async () => { await inviteToTeam(team.id, email); setInviteEmail(""); }, `Invite sent to ${email}.`);
  };

  const pill = status.ok ? "bg-green-100 text-green-800 border-green-300" : "bg-amber-50 text-amber-800 border-amber-300";

  return (
    <div className="rounded-xl border bg-white shadow-sm p-5 mt-6" data-testid="team-panel">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-lg font-bold text-[#1f3a68]">👥 {team ? "My Team" : "Teams"}</h2>
        <span className="text-xs text-gray-500">Teams of {limits.min}–{limits.max} members</span>
      </div>

      <TeamInvitations hackathonId={hackathon.id} onChange={rerender} />

      {!ready && <p className="text-sm text-gray-500 italic text-center py-3">Loading teams…</p>}

      {msg.text && (
        <p role={msg.type === "error" ? "alert" : "status"} className={`text-sm rounded-md px-3 py-2 mb-3 border ${msg.type === "error" ? "bg-red-50 border-red-300 text-red-700" : "bg-green-50 border-green-300 text-green-700"}`}>
          {msg.text}
        </p>
      )}

      {ready && joined && team && (
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="text-base font-bold">{team.name}</span>
            {isLeader && <span className="text-xs bg-[#1f3a68] text-white font-semibold rounded-full px-2 py-0.5">Leader</span>}
            <span className="text-xs border rounded-full px-2 py-0.5 text-gray-600">{team.isOpen ? "Open to join" : "Invite only"}</span>
            <span className="text-xs text-gray-500 ml-auto">{team.members.length} / {limits.max} members</span>
          </div>

          <p className={`text-xs border rounded-md px-3 py-1.5 mb-3 ${pill}`}>
            {status.ok ? "✓ Your team meets this hackathon's size requirement and can submit." : status.problem}
          </p>
          {lock && <p className="text-xs bg-gray-100 border rounded-md px-3 py-1.5 mb-3 text-gray-700">🔒 {lock}</p>}

          <ul className="divide-y border rounded-md mb-3">
            {team.members.map((email) => (
              <li key={email} className="flex items-center justify-between px-3 py-2 text-sm">
                <span>
                  {nameOf(email)} {email === team.leaderEmail && <span title="Team leader">⭐</span>}
                  <span className="block text-xs text-gray-500">{email}</span>
                </span>
                {isLeader && email !== team.leaderEmail && !lock && (
                  <button disabled={busy} onClick={() => confirm(`Remove ${nameOf(email)} from the team?`) && run(() => removeTeamMember(team.id, email), `${nameOf(email)} was removed.`)}
                    className="text-xs text-red-600 font-semibold hover:underline disabled:opacity-50">Remove</button>
                )}
              </li>
            ))}
          </ul>

          {isLeader && !lock && (
            <div className="space-y-3 mb-3">
              <form noValidate onSubmit={handleInvite} className="flex gap-2">
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="Invite a teammate by email"
                  aria-label="Teammate email"
                  className="flex-1 p-2 rounded-md border border-gray-300 bg-gray-50 text-sm"
                />
                <button disabled={busy} className="bg-[#5B8FCF] text-white text-sm font-semibold rounded-md px-4 disabled:opacity-50">Send invite</button>
              </form>
              {sent.length > 0 && (
                <ul className="text-xs space-y-1">
                  {sent.map((i) => (
                    <li key={i.id} className="flex items-center justify-between bg-gray-50 border rounded px-2 py-1">
                      <span>⏳ Waiting for <strong>{i.email}</strong></span>
                      <button disabled={busy} onClick={() => run(() => cancelTeamInvite(i.id))} className="text-red-600 font-semibold hover:underline">Cancel</button>
                    </li>
                  ))}
                </ul>
              )}
              <label className="flex items-center gap-2 text-xs text-gray-700">
                <input type="checkbox" checked={team.isOpen} disabled={busy} onChange={(e) => run(() => setTeamOpen(team.id, e.target.checked))} />
                Let any registered participant join this team while there's room
              </label>
            </div>
          )}

          {!lock && (
            <div className="flex gap-3 justify-end">
              <button disabled={busy} onClick={() => confirm("Leave this team?") && run(() => leaveTeam(team.id), "You left the team.")}
                className="text-sm border border-red-300 text-red-600 font-semibold rounded-md px-4 py-1.5 disabled:opacity-50">Leave team</button>
              {isLeader && !hasSubmission && (
                <button disabled={busy} onClick={() => confirm("Disband this team for everyone?") && run(() => disbandTeam(team.id), "Team disbanded.")}
                  className="text-sm bg-red-600 text-white font-semibold rounded-md px-4 py-1.5 disabled:opacity-50">Disband team</button>
              )}
            </div>
          )}
        </div>
      )}

      {ready && joined && !team && (
        <div className="space-y-4">
          <p className="text-xs text-gray-600">
            {limits.min > 1
              ? `This hackathon needs teams of ${limits.min}–${limits.max}, so you'll need a team before you can submit.`
              : "You can submit on your own, or team up with others."}
          </p>
          <form onSubmit={handleCreate} className="flex flex-wrap gap-2 items-center">
            <input
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="New team name"
              aria-label="Team name"
              maxLength={40}
              className="flex-1 min-w-[10rem] p-2 rounded-md border border-gray-300 bg-gray-50 text-sm"
            />
            <label className="flex items-center gap-1 text-xs text-gray-700">
              <input type="checkbox" checked={openTeam} onChange={(e) => setOpenTeam(e.target.checked)} /> Open to join
            </label>
            <button disabled={busy} className="bg-[#5B8FCF] text-white text-sm font-semibold rounded-md px-4 py-2 disabled:opacity-50">Create team</button>
          </form>

          <div>
            <p className="text-sm font-semibold text-[#1f3a68] mb-2">Join an existing team</p>
            {otherTeams.length === 0 ? (
              <p className="text-xs text-gray-500 italic">No teams yet — create the first one.</p>
            ) : (
              <ul className="space-y-2">
                {otherTeams.map((t) => {
                  const full = t.members.length >= limits.max;
                  return (
                    <li key={t.id} className="flex items-center justify-between border rounded-md px-3 py-2 text-sm">
                      <span>
                        <strong>{t.name}</strong>
                        <span className="block text-xs text-gray-500">
                          led by {nameOf(t.leaderEmail)} · {t.members.length}/{limits.max} members · {t.isOpen ? "open" : "invite only"}
                        </span>
                      </span>
                      <button
                        disabled={busy || full || !t.isOpen}
                        onClick={() => run(() => joinTeam(t.id), `You joined ${t.name}.`)}
                        className="bg-[#5B8FCF] text-white text-xs font-semibold rounded px-3 py-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {full ? "Full" : t.isOpen ? "Join" : "Invite only"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
