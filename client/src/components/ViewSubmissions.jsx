import { Link, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { currentUser } from "@/lib/auth";
import {
  deleteSubmission,
  evaluationCountForSubmission,
  refreshEvaluations,
  refreshSubmissions,
  refreshHackathons,
  refreshUsers,
  submissionsForOrganizer,
  getHackathon,
} from "@/lib/store";

function ViewSubmissionsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  const refresh = () => setItems(submissionsForOrganizer());

  useEffect(() => {
    const user = currentUser();
    if (!user) { navigate("/login"); return; }
    if (!["admin", "organizer"].includes(user.role)) { navigate("/"); return; }

    // Re-fetch latest data from server then render
    Promise.all([refreshSubmissions(), refreshHackathons(), refreshUsers(), refreshEvaluations()])
      .finally(() => {
        refresh();
        setLoading(false);
      });
  }, [navigate]);

  if (loading) {
    return (
      <div className="min-h-screen bg-white">
        <SiteHeader active="dashboard" />
        <p className="text-center mt-20 text-gray-500">Loading submissions…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="dashboard" />

      <header className="bg-[#5B8FCF] px-6 py-4 flex items-center justify-between">
        <h1 className="text-white text-xl font-bold">View Submissions</h1>
        <Link to={currentUser()?.role === "admin" ? "/admin-dashboard" : "/organizer-dashboard"} className="text-white text-2xl">←</Link>
      </header>

      <main className="max-w-4xl mx-auto p-8 space-y-4">
        {message && (
          <div role="alert" className="rounded-md bg-red-50 border border-red-300 text-red-700 px-4 py-2 text-sm font-semibold">{message}</div>
        )}
        {items.length === 0 && (
          <p className="text-center text-gray-500 py-10">No submissions yet.</p>
        )}

        {items.map((s) => {
          const h = getHackathon(s.hackathonId);
          const evaluated = evaluationCountForSubmission(s.id);

          return (
            <div
              key={s.id}
              className="bg-[#cfe0f3] rounded-xl p-5 flex justify-between items-start"
            >
              <div className="w-full pr-4">
                <h3 className="font-bold">{s.projectTitle}</h3>

                <p className="text-sm mt-1">
                  <span className="font-semibold">Team:</span>{" "}
                  {s.teamMembers || "—"}
                </p>

                <p className="text-sm">
                  <span className="font-semibold">Hackathon:</span>{" "}
                  {h?.title || "—"}{h?.category ? ` (${h.category})` : ""}
                </p>

                <p className="text-sm">
                  <span className="font-semibold">Submitted by:</span>{" "}
                  {s.participantEmail || "—"}
                </p>

                <p className="text-sm">
                  <span className="font-semibold">Status:</span>{" "}
                  <span className="text-green-700 font-semibold">{s.status}{evaluated > 0 ? ` (${evaluated} judge${evaluated === 1 ? "" : "s"})` : ""}</span>
                </p>

                <p className="text-sm text-gray-700 mt-2">{s.description}</p>

                <div className="flex gap-4 mt-2">
                  {s.githubLink && (
                    <a href={s.githubLink} target="_blank" rel="noreferrer" className="text-sm text-blue-700 font-semibold underline">
                      💻 GitHub
                    </a>
                  )}
                  {s.demoLink && (
                    <a href={s.demoLink} target="_blank" rel="noreferrer" className="text-sm text-purple-700 font-semibold underline">
                      🔗 Demo
                    </a>
                  )}
                </div>

                <div className="mt-3">
                  {s.fileData ? (
                    <div className="flex gap-3 flex-wrap">
                      <a
                        href={s.fileData}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-700 font-semibold underline text-sm"
                      >
                        📄 Open File
                      </a>
                      <a
                        href={s.fileData}
                        download={s.fileName || "submission"}
                        className="text-green-700 font-semibold underline text-sm"
                      >
                        ⬇ Download
                      </a>
                    </div>
                  ) : (
                    <p className="text-xs text-gray-500">
                      📎 {s.fileName || "No file attached"}
                    </p>
                  )}
                </div>
              </div>

              {evaluated > 0 ? (
                <button
                  disabled
                  title={`Evaluated by ${evaluated} judge${evaluated === 1 ? "" : "s"} — can't be removed.`}
                  className="bg-gray-300 text-gray-500 text-xs font-semibold rounded px-3 py-1.5 flex-shrink-0 cursor-not-allowed"
                >
                  🔒 Evaluated
                </button>
              ) : (
                <button
                  onClick={() => {
                    if (!confirm("Delete submission?")) return;
                    setMessage("");
                    deleteSubmission(s.id)
                      .then(refresh)
                      .catch((e) => { setMessage(e.message || "Could not delete the submission."); refresh(); });
                    refresh();
                  }}
                  className="bg-red-600 text-white text-xs font-semibold rounded px-3 py-1.5 flex-shrink-0"
                >
                  Delete
                </button>
              )}
            </div>
          );
        })}
      </main>
    </div>
  );
}

export default ViewSubmissionsPage;
