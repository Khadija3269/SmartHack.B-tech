import mongoose from "mongoose";

const TimelineItemSchema = new mongoose.Schema({
  label: String,
  date: String,
}, { _id: false });

const HackathonSchema = new mongoose.Schema({
  title: String,
  theme: String,
  startDate: String,
  endDate: String,
  location: String,
  duration: String,
  description: String,
  teamSize: String,
  minTeamSize: { type: Number, default: 0 }, // derived from teamSize by the API
  maxTeamSize: { type: Number, default: 0 },
  rewards: String,
  category: { type: String, default: "" },          // primary category (kept for older screens)
  categories: { type: [String], default: [] },      // all categories, primary first (Member 1 — multiple categories)
  archived: { type: Boolean, default: false },
  archivedAt: { type: Date, default: null },
  // Why it's archived: "ended" (end date passed), "manual" (archived by hand) or
  // "deleted" (an organizer/admin deleted it — kept, never destroyed).
  archivedReason: { type: String, default: "" },
  archivedBy: { type: String, default: "" },
  submissionDeadline: { type: String, default: "" },
  timeline: { type: [TimelineItemSchema], default: [] },
  organizerEmail: { type: String, default: "system" },
  // Member 3 — closing lifecycle. closingDate is set when the hackathon is created (on or after the
  // end date). When it arrives the admins are notified; an admin then closes the hackathon, which
  // locks it for good and issues the certificates.
  closingDate: { type: String, default: "" },
  closingNotifiedAt: { type: Date, default: null },
  closed: { type: Boolean, default: false },
  closedAt: { type: Date, default: null },
  closedBy: { type: String, default: "" },
}, { timestamps: true });

export default mongoose.model("Hackathon", HackathonSchema);
