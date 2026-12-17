import { Link, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { createHackathon, freeSlotFor, getCategories, hackathonProblems, myCategories, refreshCategories, refreshHackathons, refreshUsers } from "@/lib/store";
import { localDateStr, addDays, HACKATHON_POLICIES, MAX_CATEGORIES, MAX_CLOSING_DAYS_AFTER_END } from "@/lib/validation";
import { currentUser } from "@/lib/auth";

function CreateHackathonPage() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [theme, setTheme] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [location, setLocation] = useState("Sultan Qaboos University");
  const [duration, setDuration] = useState("48 Hours");
  const [teamSize, setTeamSize] = useState("2–5 members");
  const [rewards, setRewards] = useState("Certificates and prizes for the top teams.");
  const [description, setDescription] = useState("");
  const me = currentUser();
  const [allowed, setAllowed] = useState(myCategories());
  const [category, setCategory] = useState(allowed[0] || "");
  const [extraCategories, setExtraCategories] = useState([]);
  const [submissionDeadline, setSubmissionDeadline] = useState("");
  const [closingDate, setClosingDate] = useState("");
  const [closingTouched, setClosingTouched] = useState(false);
  const [timeline, setTimeline] = useState([{ label: "", date: "" }]);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState([]);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);
  const today = localDateStr();

  useEffect(() => {
    // Pull the latest category assignment (an admin may have changed it).
    Promise.all([refreshUsers(), refreshCategories(), refreshHackathons()]).finally(() => {
      const cats = myCategories();
      setAllowed(cats);
      setCategory((cur) => (cats.includes(cur) ? cur : cats[0] || ""));
    });
  }, []);

  // Suggest a closing date a week after the end date (the creator can change it; it's required).
  useEffect(() => {
    if (!closingTouched && endDate) setClosingDate(addDays(endDate, 7));
  }, [endDate, closingTouched]);
  const allCategories = [category, ...extraCategories.filter((c) => c !== category)].filter(Boolean);
  const toggleExtra = (c) => setExtraCategories((cur) => cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]);

  const updateTimelineRow = (i, field, value) => {
    setTimeline((rows) => rows.map((r, idx) => idx === i ? { ...r, [field]: value } : r));
  };
  const addTimelineRow = () => setTimeline((rows) => [...rows, { label: "", date: "" }]);
  const removeTimelineRow = (i) => setTimeline((rows) => rows.filter((_, idx) => idx !== i));

  const draft = () => ({
    title: name.trim(),
    theme: theme.trim() || category,
    startDate,
    endDate,
    location,
    duration,
    teamSize,
    rewards,
    description: description.trim(),
    category,
    categories: allCategories,
    submissionDeadline,
    closingDate,
    timeline: timeline.filter((r) => r.label.trim() || r.date),
  });

  // Live feedback once the form has been submitted once (so it doesn't nag while typing the first time).
  useEffect(() => {
    if (touched) setErrors(hackathonProblems(draft()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touched, name, startDate, endDate, location, duration, teamSize, submissionDeadline, timeline, closingDate, category, extraCategories]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!category || !allowed.includes(category)) {
      setError("⚠️ You can only create hackathons in your assigned categories.");
      return;
    }
    if (!name.trim() || !startDate || !endDate || !description.trim()) {
      setError("⚠️ Name, dates, and description are required.");
      return;
    }
    if (!closingDate) {
      setError("⚠️ A closing date is required.");
      return;
    }
    setError("");
    setTouched(true);
    const problems = hackathonProblems(draft());
    setErrors(problems);
    if (problems.length) return;
    setSaving(true);
    try {
      await createHackathon(draft());
      navigate("/hackathon-created");
    } catch (err) {
      // The server checks everything again (e.g. a clash with a hackathon you can't see yet).
      setErrors(err.errors?.length ? err.errors : [err.message || "Could not create the hackathon."]);
      setTouched(true);
    } finally {
      setSaving(false);
    }
  };

  // Keep the pickers inside the rules: nothing in the past, end after start, deadline inside the event.
  const timelineMin = startDate ? `${startDate}T00:00` : `${today}T00:00`;
  const timelineMax = endDate ? `${endDate}T23:59` : undefined;

  const inputClass = "w-full p-2.5 rounded-md border border-gray-300 bg-gray-50 text-sm";

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="dashboard" />
      <header className="bg-[#5B8FCF] py-4 px-6">
        <h1 className="text-xl font-bold text-[#1f3a68]">Create Hackathon</h1>
      </header>
      <main className="max-w-3xl mx-auto p-8">
        <form noValidate onSubmit={handleCreate} className="rounded-xl border bg-white p-8 shadow-sm space-y-5">
          <div>
            <label className="block font-bold text-sm mb-2">Hackathon Name</label>
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
          </div>

          <div className="grid grid-cols-2 gap-5">
            <div>
              <label className="block font-bold text-sm mb-2">Theme</label>
              <input className={inputClass} value={theme} onChange={(e) => setTheme(e.target.value)} />
            </div>
            <div>
              <label className="block font-bold text-sm mb-2" htmlFor="ch-category">Category</label>
              <select id="ch-category" className={inputClass} value={category} onChange={(e) => { setCategory(e.target.value); setExtraCategories((cur) => cur.filter((c) => c !== e.target.value)); }}>
                {allowed.length === 0 && <option value="">No category assigned</option>}
                {getCategories().filter((c) => allowed.includes(c)).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              {me?.role === "organizer" && (
                <p className="text-xs text-gray-500 mt-1">
                  {allowed.length ? "Limited to the categories you were assigned." : "Ask an admin to assign you a category first."}
                </p>
              )}
              {me?.role === "admin" && (
                <p className="text-xs text-gray-500 mt-1">
                  Need a new one? <Link to="/manage-categories" className="text-[#5B8FCF] font-semibold underline">Add a category</Link>
                </p>
              )}
            </div>
          </div>

          {allowed.length > 1 && (
            <div>
              <span className="block font-bold text-sm mb-2">Additional categories <span className="font-normal text-gray-500">(optional — up to {MAX_CATEGORIES} in total)</span></span>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Additional categories">
                {getCategories().filter((c) => allowed.includes(c) && c !== category).map((c) => {
                  const on = extraCategories.includes(c);
                  const full = !on && allCategories.length >= MAX_CATEGORIES;
                  return (
                    <button type="button" key={c} onClick={() => toggleExtra(c)} disabled={full} aria-pressed={on}
                      className={`px-3 py-1 rounded-full text-sm font-semibold border ${on ? "bg-[#5B8FCF] text-white border-[#5B8FCF]" : "bg-white text-[#1f3a68] border-gray-300"} disabled:opacity-40`}>
                      {on ? "✓ " : ""}{c}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-gray-500 mt-1">The hackathon appears under every category you pick; the first one above is its main category.</p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-5">
            <div>
              <label className="block font-bold text-sm mb-2">Start Date</label>
              <input type="date" min={today} className={inputClass} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div>
              <label className="block font-bold text-sm mb-2">End Date</label>
              <input type="date" min={startDate || today} className={inputClass} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-5">
            <div>
              <label className="block font-bold text-sm mb-2">Location</label>
              <input className={inputClass} value={location} onChange={(e) => setLocation(e.target.value)} />
            </div>
            <div>
              <label className="block font-bold text-sm mb-2">Duration</label>
              <input className={inputClass} value={duration} onChange={(e) => setDuration(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-5">
            <div>
              <label className="block font-bold text-sm mb-2">Team Size</label>
              <input className={inputClass} value={teamSize} onChange={(e) => setTeamSize(e.target.value)} />
              <p className="text-xs text-gray-500 mt-1">Enforced when teams form and submit, e.g. “2–5 members”.</p>
            </div>
            <div>
              <label className="block font-bold text-sm mb-2">Rewards</label>
              <input className={inputClass} value={rewards} onChange={(e) => setRewards(e.target.value)} />
            </div>
          </div>

          <div>
            <label className="block font-bold text-sm mb-2">Description</label>
            <textarea className={inputClass} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <div>
            <label className="block font-bold text-sm mb-2">Submission Deadline</label>
            <input
              type="date"
              min={startDate || today}
              max={endDate || undefined}
              className={inputClass}
              value={submissionDeadline}
              onChange={(e) => setSubmissionDeadline(e.target.value)}
            />
            <p className="text-xs text-gray-500 mt-1">When participants must submit their project by (must fall between the start and end dates; the last day counts).</p>
          </div>

          <div>
            <label className="block font-bold text-sm mb-2" htmlFor="ch-closing">Closing Date <span className="text-red-600">*</span></label>
            <input
              id="ch-closing"
              type="date"
              required
              min={endDate || startDate || today}
              max={endDate ? addDays(endDate, MAX_CLOSING_DAYS_AFTER_END) : undefined}
              className={inputClass}
              value={closingDate}
              onChange={(e) => { setClosingDate(e.target.value); setClosingTouched(true); }}
            />
            <p className="text-xs text-gray-500 mt-1">
              On this day the admins are notified to close the hackathon. Closing locks it and emails PDF certificates to
              participants, judges, mentors and organizers. Must be on or after the end date (within {MAX_CLOSING_DAYS_AFTER_END} days) — leave time for judging.
            </p>
          </div>

          <div>
            <label className="block font-bold text-sm mb-2">Event Timeline</label>
            <div className="space-y-2">
              {timeline.map((row, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <input
                    className={inputClass}
                    placeholder="Milestone (e.g. Opening Ceremony)"
                    value={row.label}
                    onChange={(e) => updateTimelineRow(i, "label", e.target.value)}
                  />
                  <input
                    type="datetime-local"
                    min={timelineMin}
                    max={timelineMax}
                    className={inputClass}
                    value={row.date}
                    onChange={(e) => updateTimelineRow(i, "date", e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => removeTimelineRow(i)}
                    className="text-red-500 font-bold px-2"
                    title="Remove milestone"
                  >×</button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={addTimelineRow}
              className="mt-2 text-sm font-semibold text-[#5B8FCF] hover:underline"
            >+ Add milestone</button>
          </div>

          <details className="rounded-md border border-[#5B8FCF]/40 bg-[#eef4fb] px-4 py-3 text-sm">
            <summary className="cursor-pointer font-semibold text-[#1f3a68]">📋 Hackathon policies — every hackathon must follow these</summary>
            <ul className="list-disc list-inside mt-2 space-y-0.5 text-gray-700">
              {HACKATHON_POLICIES.map((p) => <li key={p}>{p}</li>)}
            </ul>
          </details>

          {error && <p className="text-red-500 text-sm font-medium">{error}</p>}
          {errors.length > 0 && (
            <div role="alert" className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700">
              <p className="font-semibold mb-1">Please fix the following:</p>
              <ul className="list-disc list-inside space-y-0.5">
                {errors.map((m, i) => <li key={i}>{m}</li>)}
              </ul>
              {errors.some((m) => /^Clashes with/.test(m)) && (() => {
                const slot = freeSlotFor(startDate, endDate, location, null, allCategories);
                return (
                  <div className="mt-2 pt-2 border-t border-red-200 text-red-800">
                    {slot && <p>Earliest free dates for this location and these categories: <strong>{slot.startDate} → {slot.endDate}</strong>.</p>}
                    <p>
                      Or change the location or category — hackathons with a different location <em>and</em> different categories can run at the
                      same time. Old event in the way? Delete (archive) it in{" "}
                      <Link to="/manage-hackathons" className="underline font-semibold">Manage Hackathons</Link>.
                    </p>
                  </div>
                );
              })()}
            </div>
          )}

          <div className="flex justify-end">
            <button type="submit" disabled={saving} className="bg-[#5B8FCF] text-white font-semibold px-7 py-2.5 rounded-md hover:opacity-90 disabled:opacity-60">
              {saving ? "Creating…" : "Create"}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}


export default CreateHackathonPage;
