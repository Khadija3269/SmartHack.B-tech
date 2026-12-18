import { Link, useNavigate, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { MentorQA } from "@/components/MentorQA";
import { DiscussionBoard } from "@/components/DiscussionBoard";
import { EventFeedback } from "@/components/EventFeedback";
import { TeamMatching } from "@/components/TeamMatching";
import { TeamPanel } from "@/components/TeamPanel";
import { AcceptedFiles } from "@/components/AcceptedFiles";
import { currentUser } from "@/lib/auth";
import { AdCard } from "@/components/AdCard";
import { announcementsFor, getHackathon, isAdLive, isArchived, isJoined, joinHackathon, joinProblem, joinWarning, leaveHackathon, refreshAnnouncements, refreshRegistrations, categoriesOf, closingDateOf, mentorForHackathon } from "@/lib/store";
import { StatusBadge } from "@/components/StatusBadge";

function HackathonDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [hack, setHack] = useState();
  const [joinedRaw, setJoined] = useState(false);
  const [announcements, setAnnouncements] = useState([]);

  useEffect(() => {
    setHack(getHackathon(id));
    setJoined(isJoined(id));
    refreshRegistrations().then(() => setJoined(isJoined(id)));
    refreshAnnouncements().then(() => setAnnouncements(announcementsFor(id).filter(isAdLive)));
  }, [id]);

  // Join/Leave only applies to participants (or logged-out visitors who get sent to login).
  // Mentors, organizers and admins never see it, even if their email happens to be in registrations.
  const viewerRole = currentUser()?.role;
  const isParticipantView = !viewerRole || viewerRole === "participant";
  const joined = isParticipantView && joinedRaw;

  if (!hack) {
    return (
      <div className="min-h-screen bg-white">
        <SiteHeader active="hackathons" />
        <p className="text-center mt-20 text-gray-500">Hackathon not found.</p>
      </div>
    );
  }

  const handleJoin = () => {
    const user = currentUser();
    if (!user) return navigate("/login");
    if (user.role !== "participant") {
      alert("Only participants can join hackathons.");
      return;
    }
    if (isArchived(hack) && !joined) {
      alert("This hackathon is archived and closed to new participants.");
      return;
    }
    if (joined) {
      leaveHackathon(id)
        .catch((e) => { setJoined(true); alert(e.message || "Could not leave this hackathon."); });
      setJoined(false);
    } else {
      try {
        // Overlapping another hackathon is allowed: warn, and let the participant decide.
        const warning = joinWarning(id);
        if (warning && !window.confirm(warning)) return;
        const p = joinHackathon(id, { confirmOverlap: !!warning });
        setJoined(true);
        p.catch((e) => { setJoined(false); alert(e.message || "Could not join hackathon."); });
      } catch (e) {
        alert(e instanceof Error ? e.message : "Could not join hackathon.");
      }
    }
  };

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="hackathons" />

      <div className="bg-[#5B8FCF] py-8 text-center relative">
        <Link to={isArchived(hack) ? "/archive" : "/hackathons"} className="absolute right-6 top-6 text-gray-800 text-2xl">←</Link>
        <h1 className="text-2xl font-bold text-gray-800">{hack.title}</h1>
        <div className="mt-2 flex justify-center"><StatusBadge hackathon={hack} /></div>
      </div>

      <main className="max-w-3xl mx-auto px-10 py-8 space-y-3 text-gray-800 text-sm">
        {isArchived(hack) && (
          <div className="rounded-md bg-gray-100 border border-gray-300 text-gray-700 px-4 py-2 font-semibold">
            {hack.archivedReason === "deleted"
              ? "🗄️ This hackathon was removed by its organizers and is archived. Joining and new submissions are closed."
              : hack.closed
                ? "🔒 This hackathon is closed. Certificates have been issued — find yours under “My Certificates”."
                : "🗄️ This hackathon has ended and is archived. Joining and new submissions are closed."}
          </div>
        )}
        <div><span className="font-bold">{categoriesOf(hack).length > 1 ? "Categories" : "Category"}:</span> {categoriesOf(hack).join(", ") || "—"}</div>
        <div><span className="font-bold">Theme:</span> {hack.theme}</div>
        <div><span className="font-bold">Date:</span> {hack.startDate} → {hack.endDate}</div>
        <div><span className="font-bold">Location:</span> {hack.location}</div>
        <div><span className="font-bold">Duration:</span> {hack.duration}</div>
        {hack.submissionDeadline && <div><span className="font-bold">Submission deadline:</span> {hack.submissionDeadline}</div>}
        <div><span className="font-bold">Closing date:</span> {closingDateOf(hack) || "—"} <span className="text-gray-500">(certificates are issued after the admin closes the hackathon)</span></div>
        <hr />
        <div><div className="font-bold mb-1">Description</div>{hack.description}</div>
        <hr />
        <div><span className="font-bold">Team Size:</span> {hack.teamSize}</div>
        <hr />
        <div><span className="font-bold">Rewards:</span> {hack.rewards}</div>
        {hack.submissionDeadline && (
          <>
            <hr />
            <div><span className="font-bold">Submission Deadline:</span> {hack.submissionDeadline}</div>
          </>
        )}
        {hack.timeline?.length > 0 && (
          <>
            <hr />
            <div>
              <div className="font-bold mb-1">Event Timeline</div>
              <ul className="list-disc list-inside space-y-1">
                {hack.timeline.map((t, i) => (
                  <li key={i}>{t.label} — {t.date}</li>
                ))}
              </ul>
            </div>
          </>
        )}
        {announcements.length > 0 && (
          <>
            <hr />
            <div>
              <div className="font-bold mb-1">📣 Announcements &amp; ads</div>
              <div className="space-y-2">
                {announcements.map((a) => <AdCard key={a.id} ad={a} />)}
              </div>
            </div>
          </>
        )}
        <hr />

        <div className="flex flex-col items-center gap-3 pt-4">
          {isParticipantView && (<button
            onClick={handleJoin}
            disabled={isArchived(hack) && !joined}
            className={`font-semibold px-10 py-3 rounded-full shadow hover:opacity-90 text-white disabled:opacity-50 disabled:cursor-not-allowed ${
              joined ? "bg-red-600" : "bg-[#5B8FCF]"
            }`}
          >
            {joined ? "Leave Hackathon" : isArchived(hack) ? "Closed" : "Join Now"}
          </button>)}
          {!joined && !isArchived(hack) && currentUser()?.role === "participant" && !joinProblem(id) && joinWarning(id) && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-300 rounded-md px-3 py-2 max-w-md text-center">⚠️ {joinWarning(id).split("\n")[0].replace(/ Are you sure you want to join\?$/, "")} You'll be asked to confirm.</p>
          )}
          {!joined && !isArchived(hack) && currentUser()?.role === "participant" && joinProblem(id) && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-300 rounded-md px-3 py-2 max-w-md text-center">{joinProblem(id)}</p>
          )}
          {joined && !isArchived(hack) && (<Link to={`/submit-project?hackathonId=${id}`} className="text-[#5B8FCF] underline text-sm font-semibold">
              Submit your project →
            </Link>)}
          {(joined || ["admin", "organizer"].includes(currentUser()?.role) || (currentUser()?.role === "mentor" && (mentorForHackathon(id) || "").toLowerCase() === (currentUser()?.email || "").toLowerCase())) && (
            <Link to={`/mentor-resources/${id}`} className="text-[#1f3a68] underline text-sm font-semibold">
              📎 Mentor messages, files &amp; videos →
            </Link>
          )}
          {(joined || ["admin", "organizer"].includes(currentUser()?.role) || (currentUser()?.role === "mentor" && (mentorForHackathon(id) || "").toLowerCase() === (currentUser()?.email || "").toLowerCase())) && (
            <Link to={`/shared-files/${id}`} className="text-[#1f3a68] underline text-sm font-semibold">
              📂 {currentUser()?.role === "participant" ? "Share files with your mentor" : currentUser()?.role === "mentor" ? "Share files with participants" : "Participant ⇄ mentor shared files"} →
            </Link>
          )}
          {hack.closed && joined && (
            <Link to="/certificates" className="text-purple-700 underline text-sm font-semibold">🎓 Download your certificate →</Link>
          )}
          <Link to="/leaderboard" className="text-[#1f3a68] underline text-sm font-semibold">
            🏆 View Leaderboard →
          </Link>
        </div>

        <div className="mt-6"><AcceptedFiles compact /></div>
        <MentorQA hackathon={hack} />
        <TeamPanel hackathon={hack} />
        <TeamMatching hackathon={hack} />
        <DiscussionBoard hackathon={hack} />
        <EventFeedback hackathon={hack} />
      </main>
    </div>
  );
}


export default HackathonDetailsPage;
