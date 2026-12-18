import mongoose from "mongoose";

// Private file sharing between a participant and the mentor assigned to their hackathon.
//  • participant → mentor: a participant sends a file to their hackathon's mentor
//  • mentor → participant(s): the mentor sends a file to one participant or to a whole team
// Only the sender, the recipients and admins can see or download a share. One file per share;
// the bytes live in a MentorFile document (messageId = "share:<id>") so lists stay small.
const FileShareSchema = new mongoose.Schema({
  hackathonId: { type: String, required: true, index: true },
  senderEmail: { type: String, required: true, lowercase: true, index: true },
  senderName: { type: String, default: "" },
  senderRole: { type: String, enum: ["participant", "mentor"], required: true },
  recipientEmails: { type: [String], default: [], index: true }, // lower-cased
  teamId: { type: String, default: "" },      // set when the mentor sent it to a whole team
  teamName: { type: String, default: "" },
  note: { type: String, default: "" },
  fileId: { type: String, default: "" },
  name: String,
  mimeType: String,
  size: Number,
  kind: String, // "video" | "image" | "document" | "archive" | "other"
  downloadedBy: { type: [String], default: [] },
}, { timestamps: true });

export default mongoose.model("FileShare", FileShareSchema);
