import mongoose from "mongoose";

// A team inside one hackathon. `members` always includes the leader.
const TeamSchema = new mongoose.Schema({
  hackathonId: { type: String, required: true, index: true },
  name: { type: String, required: true, trim: true },
  nameKey: { type: String, required: true },          // lower-cased name, unique per hackathon
  leaderEmail: { type: String, required: true, lowercase: true },
  members: { type: [String], default: [] },           // lower-cased emails
  isOpen: { type: Boolean, default: true },           // anyone registered may join while there is room
}, { timestamps: true });

TeamSchema.index({ hackathonId: 1, nameKey: 1 }, { unique: true });

export default mongoose.model("Team", TeamSchema);
