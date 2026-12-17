import mongoose from "mongoose";

// A judge's place on a hackathon. Organizers/admins send a REQUEST (status "pending"); the judge
// accepts it (→ "accepted", they can now score projects) or declines it with a reason
// (→ "declined", kept so the organizer can see why). Rows created before requests existed have no
// status and count as accepted.
const AssignmentSchema = new mongoose.Schema({
  hackathonId: { type: String, required: true },
  judgeEmail: { type: String, lowercase: true },
  status: { type: String, enum: ["pending", "accepted", "declined"], default: "pending" },
  requestedBy: { type: String, default: "" },   // email of the organizer/admin who sent the request
  requestedAt: { type: Date, default: null },
  respondedAt: { type: Date, default: null },
  declineReason: { type: String, default: "" },
}, { timestamps: true });

AssignmentSchema.index({ hackathonId: 1, judgeEmail: 1 }, { unique: true });

export default mongoose.model("Assignment", AssignmentSchema);
