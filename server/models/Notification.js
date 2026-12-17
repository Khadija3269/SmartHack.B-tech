import mongoose from "mongoose";

// Server-side in-app notifications. The browser inbox (client/src/lib/notifications.js) lives in
// localStorage, so events that happen on the server — a hackathon reaching its closing date,
// certificates being issued, a mentor sharing files — are stored here and pulled into the bell.
const NotificationSchema = new mongoose.Schema({
  email: { type: String, required: true, lowercase: true, index: true },
  type: { type: String, default: "info" },
  title: String,
  message: String,
  link: { type: String, default: null },
  read: { type: Boolean, default: false },
  key: { type: String, default: "" }, // de-duplication key (same event never notifies twice)
}, { timestamps: true });

NotificationSchema.index({ email: 1, key: 1 });

export default mongoose.model("Notification", NotificationSchema);
