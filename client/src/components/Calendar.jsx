import { Link } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { cache, getCategories, isArchived, refreshCategories, refreshHackathons, categoriesOf } from "@/lib/store";
import { MONTH_NAMES, WEEKDAYS, categoryColor, eventsOnDay, monthGrid } from "@/lib/calendar";
import { localDateStr } from "@/lib/validation";

const MAX_CHIPS = 3;

function Calendar() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [category, setCategory] = useState("All");
  const [showEnded, setShowEnded] = useState(true);
  const [selected, setSelected] = useState(localDateStr());
  const [, tick] = useState(0);

  useEffect(() => {
    Promise.all([refreshHackathons(), refreshCategories()]).finally(() => tick((n) => n + 1));
  }, []);

  const today = localDateStr();
  const hackathons = cache.hackathons.filter(
    (h) => (category === "All" || categoriesOf(h).includes(category)) && (showEnded || !isArchived(h))
  );
  const weeks = useMemo(() => monthGrid(year, month), [year, month]);
  const go = (delta) => {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  };
  const goToday = () => { setYear(now.getFullYear()); setMonth(now.getMonth()); setSelected(today); };
  const selectedEvents = eventsOnDay(hackathons, selected);
  const categories = getCategories();

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="calendar" />
      <main className="max-w-6xl mx-auto p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <h1 className="text-2xl font-bold text-[#1f3a68] mr-auto">Hackathon Calendar</h1>
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filter by category" className="border rounded-md px-2 py-1.5 text-sm bg-white">
            <option value="All">All categories</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <label className="flex items-center gap-1.5 text-sm text-gray-700">
            <input type="checkbox" checked={showEnded} onChange={(e) => setShowEnded(e.target.checked)} /> Show ended
          </label>
          <Link to="/hackathons" className="text-sm text-[#5B8FCF] underline">List view</Link>
        </div>

        <div className="flex items-center justify-between mb-3">
          <button onClick={() => go(-1)} aria-label="Previous month" className="border rounded-md px-3 py-1.5 text-sm hover:bg-gray-50">←</button>
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold" aria-live="polite">{MONTH_NAMES[month]} {year}</h2>
            <button onClick={goToday} className="text-xs border rounded-md px-2 py-1 hover:bg-gray-50">Today</button>
          </div>
          <button onClick={() => go(1)} aria-label="Next month" className="border rounded-md px-3 py-1.5 text-sm hover:bg-gray-50">→</button>
        </div>

        <div className="grid lg:grid-cols-[1fr_20rem] gap-6">
          <div className="overflow-x-auto">
            <div className="min-w-[640px] border rounded-lg overflow-hidden" role="grid" aria-label={`${MONTH_NAMES[month]} ${year}`}>
              <div className="grid grid-cols-7 bg-[#5B8FCF]/10 text-xs font-semibold text-center text-[#1f3a68]">
                {WEEKDAYS.map((d) => <div key={d} className="py-2">{d}</div>)}
              </div>
              {weeks.map((week, wi) => (
                <div key={wi} className="grid grid-cols-7">
                  {week.map((day) => {
                    const evs = eventsOnDay(hackathons, day.date);
                    const running = evs.filter((e) => e.kind === "event");
                    const markers = evs.filter((e) => e.kind !== "event");
                    const isSel = day.date === selected;
                    return (
                      <button
                        key={day.date}
                        role="gridcell"
                        onClick={() => setSelected(day.date)}
                        aria-label={`${day.date}${evs.length ? `, ${evs.length} item${evs.length === 1 ? "" : "s"}` : ""}`}
                        className={`min-h-[6.5rem] border-t border-l text-left p-1 align-top flex flex-col gap-0.5 ${day.inMonth ? "bg-white" : "bg-gray-50 text-gray-400"} ${isSel ? "ring-2 ring-inset ring-[#5B8FCF]" : "hover:bg-blue-50/40"}`}
                      >
                        <span className={`text-xs font-semibold w-5 h-5 flex items-center justify-center rounded-full ${day.date === today ? "bg-[#1f3a68] text-white" : ""}`}>{day.day}</span>
                        {running.slice(0, MAX_CHIPS).map((e) => {
                          const c = categoryColor(e.hackathon.category);
                          const ended = isArchived(e.hackathon);
                          return (
                            <span
                              key={e.hackathon.id}
                              title={`${e.hackathon.title} (${e.hackathon.startDate} → ${e.hackathon.endDate})`}
                              style={{ background: c.bg, color: c.fg, borderLeft: `3px solid ${c.bar}`, opacity: ended ? 0.55 : 1 }}
                              className="text-[10px] leading-tight rounded-sm px-1 py-0.5 truncate w-full"
                            >
                              {e.first || day.day === 1 || day.date === week[0].date ? e.hackathon.title : "\u00A0"}
                            </span>
                          );
                        })}
                        {running.length > MAX_CHIPS && <span className="text-[10px] text-gray-500">+{running.length - MAX_CHIPS} more</span>}
                        {markers.length > 0 && (
                          <span className="text-[10px] text-gray-600 mt-auto" title={markers.map((m) => `${m.label} — ${m.hackathon.title}`).join("\n")}>
                            {markers.some((m) => m.kind === "deadline") && "⏰ "}
                            {markers.some((m) => m.kind === "milestone") && `🚩${markers.filter((m) => m.kind === "milestone").length}`}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            <p className="text-xs text-gray-500 mt-2">⏰ submission deadline · 🚩 milestone · faded bars are hackathons that have ended</p>
          </div>

          <aside className="border rounded-lg p-4 h-fit bg-[#f4f7fc]" aria-label="Selected day">
            <h3 className="font-bold text-[#1f3a68] mb-2">{selected}</h3>
            {selectedEvents.length === 0 ? (
              <p className="text-sm text-gray-500 italic">Nothing scheduled this day.</p>
            ) : (
              <ul className="space-y-3">
                {selectedEvents.map((e, i) => {
                  const c = categoryColor(e.hackathon.category);
                  return (
                    <li key={i} className="bg-white rounded-md border p-3 text-sm" style={{ borderLeft: `4px solid ${c.bar}` }}>
                      <div className="text-xs font-semibold text-gray-500 mb-0.5">
                        {e.kind === "event" ? (e.first ? "Starts" : e.last ? "Ends" : "Running") : e.kind === "deadline" ? "⏰ Submission deadline" : `🚩 ${e.label}${e.time ? ` · ${e.time}` : ""}`}
                      </div>
                      <Link to={`/hackathon-details/${e.hackathon.id}`} className="font-semibold text-[#1f3a68] hover:underline">{e.hackathon.title}</Link>
                      <div className="text-xs text-gray-600">{e.hackathon.category} · {e.hackathon.location}</div>
                      <div className="text-xs text-gray-500">{e.hackathon.startDate} → {e.hackathon.endDate}</div>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
        </div>

        {hackathons.length === 0 && <p className="text-center text-gray-500 italic mt-8">No hackathons to show.</p>}
      </main>
    </div>
  );
}

export default Calendar;
