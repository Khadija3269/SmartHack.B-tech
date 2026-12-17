import mongoose from "mongoose";

// A leader invites someone (by email) to their team. Accepting also registers the
// invitee for the hackathon if they haven't joined it yet.
const TeamInviteSchema = new mongoose.Schema({
  teamId: { type: String, required: true, index: true },
  hackathonId: { type: String, required: true },
  email: { type: String, required: true, lowercase: true, index: true },
  invitedBy: { type: String, required: true, lowercase: true },
  status: { type: String, enum: ["pending", "accepted", "declined", "cancelled"], default: "pending" },
}, { timestamps: true });

export default mongoose.model("TeamInvite", TeamInviteSchema);
