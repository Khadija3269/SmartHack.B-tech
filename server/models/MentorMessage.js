import mongoose from "mongoose";

// Member 2 — Mentor Communication: a message a mentor posts to a hackathon's participants,
// optionally with files or videos attached. Each attachment's bytes live in its own MentorFile
// document (MongoDB caps a document at 16 MB), and the message only keeps their details.
// A message with attachments stays unpublished until all of its files have been uploaded, so
// participants are never notified about a half-uploaded post.
const AttachmentSchema = new mongoose.Schema({
  fileId: String,
  name: String,
  mimeType: String,
  size: Number,      // bytes
  kind: String,      // "video" | "image" | "document" | "archive" | "other"
  downloads: { type: Number, default: 0 },
}, { _id: false });

const MentorMessageSchema = new mongoose.Schema({
  hackathonId: { type: String, required: true, index: true },
  mentorEmail: { type: String, required: true, lowercase: true },
  mentorName: { type: String, default: "" },
  text: { type: String, default: "" },
  attachments: { type: [AttachmentSchema], default: [] },
  expectedFiles: { type: Number, default: 0 },
  published: { type: Boolean, default: false },
  publishedAt: { type: Date, default: null },
}, { timestamps: true });

export default mongoose.model("MentorMessage", MentorMessageSchema);
