import mongoose from "mongoose";

// The bytes of one file/video a mentor shared (see MentorMessage). Kept apart from the message
// so listing messages stays fast and each file gets the full 16 MB document allowance.
const MentorFileSchema = new mongoose.Schema({
  messageId: { type: String, required: true, index: true },
  hackathonId: { type: String, required: true },
  name: String,
  mimeType: String,
  size: Number,
  data: String, // data:<mime>;base64,...
}, { timestamps: true });

export default mongoose.model("MentorFile", MentorFileSchema);
