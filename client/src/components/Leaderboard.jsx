import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import {
  globalLeaderboard,
  judgeBreakdownFor,
  refreshAssignments,
  refreshEvaluations,
  refreshHackathons,
  refreshScoringCriteria,
  refreshSubmissions,
  refreshUsers,
} from "@/lib/store";

const MEDALS = ["🥇", "🥈", "🥉"];
const fmt = (n) => (n == null ? "—" : Number.isInteger(n) ? String(n) : n.toFixed(1));

// Every judge's scores for one project, with the average as the final row.
function JudgeBreakdown({ submissionId }) {
  const { columns, rows, averages, combined, pending, maxTotal } = judgeBreakdownFor(submissionId);
  return (
    <div className="border-t border-black/10 bg-white/70 rounded-b-xl p-4">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-600">
              <th className="py-1 pr-3 font-semibold">Judge</th>
              {columns.map((c) => (
                <th key={c.id} className="py-1 px-2 font-semibold text-center">
                  {c.name}{c.max ? <span className="font-normal text-gray-400"> /{c.max}</span> : null}
                </th>
              ))}
              <th className="py-1 pl-2 font-semibold text-center">Total{maxTotal ? <span className="font-normal text-gray-400"> /{maxTotal}</span> : null}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.judgeEmail} className="border-t border-black/5 align-top">
                <td className="py-1.5 pr-3">
                  <div className="font-medium">{r.judgeName}</div>
                  {r.feedback && <div className="text-xs text-gray-500 italic max-w-xs">“{r.feedback}”</div>}
                </td>
                {columns.map((c) => <td key={c.id} className="py-1.5 px-2 text-center">{fmt(r.scores[c.id])}</td>)}
                <td className="py-1.5 pl-2 text-center font-semibold">{fmt(r.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-[#1f3a68]/40 bg-[#5B8FCF]/10 font-bold text-[#1f3a68]">
              <td className="py-2 pr-3">Average ({rows.length} judge{rows.length === 1 ? "" : "s"})</td>
              {columns.map((c) => <td key={c.id} className="py-2 px-2 text-center">{fmt(averages.perCriterion[c.id])}</td>)}
              <td className="py-2 pl-2 text-center">{fmt(averages.total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="text-xs text-gray-600 mt-2">
        Combined score of all {rows.length} judge{rows.length === 1 ? "" : "s"}: <strong>{fmt(combined)}</strong>
        {" "}· Ranking uses the <strong>average ({fmt(averages.total)})</strong>, so projects scored by different numbers of judges are compared fairly.
      </p>
      {pending.length > 0 && (
        <p className="text-xs text-amber-700 mt-2">
          Still to evaluate: {pending.join(", ")}. The average will update as they score.
        </p>
      )}
    </div>
  );
}

function LeaderboardPage() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState({});

  useEffect(() => {
    Promise.all([refreshHackathons(), refreshSubmissions(), refreshEvaluations(), refreshScoringCriteria(), refreshAssignments(), refreshUsers()])
      .finally(() => {
        setRows(globalLeaderboard());
        setLoading(false);
      });
  }, []);

  return (
    <div className="min-h-screen bg-white">
      <SiteHeader active="hackathons" />

      <div className="bg-[#5B8FCF] py-8 text-center relative">
        <Link to="/hackathons" className="absolute right-6 top-6 text-gray-800 text-2xl">←</Link>
        <h1 className="text-2xl font-bold text-gray-800">🏆 Leaderboard</h1>
        <p className="text-sm text-gray-700 mt-1">Top teams across every hackathon on HackHub</p>
      </div>

      <main className="max-w-3xl mx-auto px-6 py-8">
        {loading && <p className="text-center text-gray-500 py-10">Loading…</p>}

        {!loading && rows.length === 0 && (
          <p className="text-center text-gray-500 py-10">No judged submissions yet across any hackathon.</p>
        )}

        {!loading && rows.length > 0 && (
          <div className="space-y-3">
            {rows.map((row) => {
              const key = `${row.hackathon.id}-${row.submission.id}`;
              const isOpen = !!open[key];
              return (
                <div
                  key={key}
                  className={`rounded-xl border ${row.rank <= 3 ? "bg-[#fff8e6] border-yellow-300" : "bg-[#f4f7fc] border-gray-200"}`}
                >
                  <div className="p-4 flex items-center gap-4">
                    <div className="w-10 text-center text-xl font-bold shrink-0">
                      {MEDALS[row.rank - 1] || `#${row.rank}`}
                    </div>
                    <div className="flex-1">
                      <div className="font-bold">{row.submission.projectTitle || "Untitled project"}</div>
                      <div className="text-xs text-gray-600">
                        {row.submission.teamMembers || row.submission.participantEmail}
                      </div>
                      <Link
                        to={`/hackathon-details/${row.hackathon.id}`}
                        className="text-xs text-[#5B8FCF] underline"
                      >
                        {row.hackathon.title}
                      </Link>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-bold text-[#1f3a68]">{row.avgScore.toFixed(1)} pts</div>
                      <div className="text-xs text-gray-500">
                        avg of {row.judgeCount} judge{row.judgeCount === 1 ? "" : "s"}
                      </div>
                      <button
                        onClick={() => setOpen((o) => ({ ...o, [key]: !o[key] }))}
                        aria-expanded={isOpen}
                        className="mt-1 text-xs font-semibold text-[#5B8FCF] underline"
                      >
                        {isOpen ? "Hide judge scores ▲" : "Judge scores ▼"}
                      </button>
                    </div>
                  </div>
                  {isOpen && <JudgeBreakdown submissionId={row.submission.id} />}
                </div>
              );
            })}
          </div>
        )}

        <p className="text-xs text-gray-400 mt-6 text-center">
          Ranks every judged submission across all hackathons together by the average of its judges'
          totals. Open “Judge scores” on a row to see every judge's evaluation and the average.
          Hackathons with no judged submissions don't appear here.
        </p>
      </main>
    </div>
  );
}

export default LeaderboardPage;
