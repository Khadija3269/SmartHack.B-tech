import { useNavigate, useSearchParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { currentUser } from "@/lib/auth";
import {
  evaluationCountForSubmission,
  getHackathon,
  isArchived,
  myJoinedHackathons,
  refreshEvaluations,
  refreshRegistrations,
  refreshSubmissions,
  refreshTeams,
  refreshUsers,
  submissionForMe,
  submitProject,
  teamStatus,
  updateSubmission,
} from "@/lib/store";
import { AcceptedFiles } from "@/components/AcceptedFiles";
import { FILE_ACCEPT_ATTR, deadlinePassed, validateFileMeta } from "@/lib/validation";

function SubmitProjectPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const search = Object.fromEntries([...searchParams]);

  const [available, setAvailable] = useState([]);
  const [hackathonId, setHackathonId] = useState(search.hackathonId || "");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [members, setMembers] = useState("");
  const [category, setCategory] = useState("AI");
  const [githubLink, setGithubLink] = useState("");
  const [demoLink, setDemoLink] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileData, setFileData] = useState("");
  const [error, setError] = useState("");              // ← was missing
  const [alreadySubmitted, setAlreadySubmitted] = useState(false);
  const [existingSubmissionId, setExistingSubmissionId] = useState(null);
  const [isPastDeadline, setIsPastDeadline] = useState(false);
  const [locked, setLocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [version, tick] = useState(0);

  useEffect(() => {
    const me = currentUser();
    if (!me) {
      navigate("/login");
      return;
    }
    const load = () => {
      const joined = myJoinedHackathons().filter((h) => !isArchived(h)); // archived events are closed
      setAvailable(joined);
      setHackathonId((cur) => cur || joined[0]?.id || "");
      tick((n) => n + 1);
    };
    load();
    // Teams, submissions and evaluations decide what this page allows.
    Promise.all([refreshRegistrations(), refreshTeams(), refreshSubmissions(), refreshEvaluations(), refreshUsers()]).finally(load);
  }, [navigate]);

  useEffect(() => {
    if (!hackathonId) {
      setAlreadySubmitted(false);
      setExistingSubmissionId(null);
      setIsPastDeadline(false);
      return;
    }

    const existing = submissionForMe(hackathonId); // my team's entry (or mine, when solo)
    if (existing) {
      setAlreadySubmitted(true);
      setExistingSubmissionId(existing.id);
      setLocked(evaluationCountForSubmission(existing.id) > 0);
      setTitle(existing.projectTitle || "");
      setDesc(existing.description || "");
      setMembers(existing.teamMembers || "");
      setCategory(existing.category || "AI");
      setGithubLink(existing.githubLink || "");
      setDemoLink(existing.demoLink || "");
      setFileName(existing.fileName || "");
      setFileData(existing.fileData || "");
    } else {
      setAlreadySubmitted(false);
      setExistingSubmissionId(null);
      setLocked(false);
      setTitle("");
      setDesc("");
      setMembers("");
      setCategory("AI");
      setGithubLink("");
      setDemoLink("");
      setFileName("");
      setFileData("");
    }

    // A "YYYY-MM-DD" deadline runs through the end of that day.
    const hack = available.find(h => h.id === hackathonId);
    setIsPastDeadline(deadlinePassed(hack?.submissionDeadline || hack?.endDate));
  }, [hackathonId, available, version]);

  const isValidUrl = (v) => !v.trim() || /^https?:\/\/.+/i.test(v.trim());

  const team = hackathonId ? teamStatus(hackathonId) : null;

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!hackathonId)
      return setError("⚠️ Please select a hackathon (you must join one first).");
    if (team && !team.ok)
      return setError(`⚠️ ${team.problem}`);
    if (!title.trim() || !desc.trim())
      return setError("⚠️ Title and description are required.");
    if (!isValidUrl(githubLink))
      return setError("⚠️ GitHub link must be a valid URL starting with http:// or https://");
    if (!isValidUrl(demoLink))
      return setError("⚠️ Demo link must be a valid URL starting with http:// or https://");
    if (fileName) {
      const fileProblem = validateFileMeta(fileName, null);
      if (fileProblem) return setError(`⚠️ ${fileProblem}`);
    }

    setError("");

    const payload = {
      hackathonId,
      projectTitle: title.trim(),
      description: desc.trim(),
      teamMembers: members.trim(),
      category,
      githubLink: githubLink.trim(),
      demoLink: demoLink.trim(),
      fileName,
      fileData,
    };

    setSaving(true);
    try {
      if (alreadySubmitted && existingSubmissionId) {
        await updateSubmission(existingSubmissionId, payload);
      } else {
        await submitProject(payload);
      }
      navigate("/confirmation");
    } catch (err) {
      setError(`⚠️ ${err.message || "Could not save your submission."}`); // e.g. wrong file contents, deadline passed
    } finally {
      setSaving(false);
    }
  };

  const inputClass = "w-full p-2.5 rounded-md border border-gray-300 bg-gray-50 text-sm";

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="dashboard" />

      <header className="bg-[#5B8FCF] py-6 text-center">
        <h1 className="text-2xl font-bold text-[#1f3a68]">Submit your Project</h1>
      </header>

      <main className="max-w-4xl mx-auto p-8">
        {available.length === 0 ? (
          <div className="text-center py-16 text-gray-500">
            <p className="text-lg font-semibold mb-2">You haven't joined any hackathon yet.</p>
            <p className="text-sm">Browse hackathons and join one before submitting a project.</p>
            <button
              onClick={() => navigate("/hackathons")}
              className="mt-5 bg-[#5B8FCF] text-white font-semibold px-6 py-2 rounded hover:opacity-90"
            >
              Browse Hackathons
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="grid md:grid-cols-2 gap-8">
            {/* LEFT SIDE */}
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-semibold mb-1">Select Hackathon</label>
                <select
                  className={inputClass}
                  value={hackathonId}
                  onChange={(e) => setHackathonId(e.target.value)}
                >
                  {available.map(h => (
                    <option key={h.id} value={h.id}>{h.title}</option>
                  ))}
                </select>
              </div>

              <input
                className={inputClass}
                placeholder="Project Name *"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={isPastDeadline || locked}
              />

              <textarea
                className={inputClass}
                rows={4}
                placeholder="Description *"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                disabled={isPastDeadline || locked}
              />

              <input
                type="url"
                className={inputClass}
                placeholder="GitHub Link (https://github.com/...)"
                value={githubLink}
                onChange={(e) => setGithubLink(e.target.value)}
                disabled={isPastDeadline || locked}
              />

              <input
                type="url"
                className={inputClass}
                placeholder="Demo Link (live site, video, etc.)"
                value={demoLink}
                onChange={(e) => setDemoLink(e.target.value)}
                disabled={isPastDeadline || locked}
              />

              {team && (
                <div className={`rounded-md border px-3 py-2 text-sm ${team.ok ? "bg-green-50 border-green-300 text-green-800" : "bg-amber-50 border-amber-300 text-amber-800"}`}>
                  <p className="font-semibold">
                    {team.team ? `Team: ${team.team.name} (${team.count} member${team.count === 1 ? "" : "s"})` : "Submitting on your own"}
                  </p>
                  {team.ok ? (
                    <p className="text-xs">Teams of {team.limits.min}–{team.limits.max} are allowed here — you're good to submit.</p>
                  ) : (
                    <p className="text-xs">
                      {team.problem}{" "}
                      <button type="button" onClick={() => navigate(`/hackathon-details/${hackathonId}`)} className="underline font-semibold">Manage your team →</button>
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-sm font-semibold mb-1">Category</label>
                <select
                  className={inputClass}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  disabled={isPastDeadline || locked}
                >
                  <option>AI</option>
                  <option>Web</option>
                  <option>Mobile</option>
                  <option>Data Science</option>
                  <option>Cybersecurity</option>
                  <option>Game Development</option>
                </select>
              </div>
            </div>

            {/* RIGHT SIDE */}
            <div>
              <label className="block font-semibold text-sm mb-2">Upload file</label>
              <input
                type="file"
                accept={FILE_ACCEPT_ATTR}
                className="border p-2 w-full rounded"
                disabled={isPastDeadline || locked}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const fileProblem = validateFileMeta(file.name, file.size);
                  if (fileProblem) {
                    setError(`⚠️ ${fileProblem}`);
                    e.target.value = "";
                    return;
                  }
                  setError("");
                  const reader = new FileReader();
                  reader.onload = () => {
                    setFileName(file.name);
                    setFileData(String(reader.result || ""));
                  };
                  reader.readAsDataURL(file);
                }}
              />
              <div className="mt-2"><AcceptedFiles /></div>
              {fileName && (
                <p className="text-sm mt-2 text-gray-600">Selected: {fileName}</p>
              )}

              {error && (
                <p className="text-red-500 text-sm mt-3">{error}</p>
              )}

              {locked && (
                <p className="text-gray-700 font-semibold text-sm mt-3 bg-gray-100 p-3 rounded border border-gray-300">
                  🔒 Judges have already scored this project, so it can no longer be edited.
                </p>
              )}

              {alreadySubmitted && !isPastDeadline && !locked && (
                <p className="text-blue-600 font-semibold text-sm mt-3 bg-blue-100 p-3 rounded border border-blue-300">
                  You have already submitted a project. You can update it until the deadline.
                </p>
              )}

              {alreadySubmitted && isPastDeadline && (
                <p className="text-red-600 font-semibold text-sm mt-3 bg-red-100 p-3 rounded border border-red-300">
                  The deadline for this hackathon has passed. You can no longer edit your submission.
                </p>
              )}

              {!alreadySubmitted && isPastDeadline && (
                <p className="text-red-600 font-semibold text-sm mt-3 bg-red-100 p-3 rounded border border-red-300">
                  The submission deadline for this hackathon has passed, so new submissions are no longer accepted.
                </p>
              )}

              {!isPastDeadline && !locked && (
                <button
                  type="submit"
                  disabled={saving || (team && !team.ok)}
                  className="mt-5 px-6 py-2 rounded text-white bg-[#5B8FCF] hover:opacity-90 font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {saving ? "Saving…" : alreadySubmitted ? "Update Project" : "Submit"}
                </button>
              )}
            </div>
          </form>
        )}
      </main>
    </div>
  );
}

export default SubmitProjectPage;
