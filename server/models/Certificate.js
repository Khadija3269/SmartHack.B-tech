import mongoose from "mongoose";

// Member 2/3 — Certificates. One row per person per role per hackathon, created when an admin
// closes the hackathon. The PDF is regenerated on demand from these fields, so nothing large is
// stored, and `code` lets anyone verify a certificate is genuine.
const CertificateSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true },
  hackathonId: { type: String, required: true, index: true },
  hackathonTitle: String,
  startDate: String,
  endDate: String,
  location: String,
  recipientEmail: { type: String, required: true, lowercase: true, index: true },
  recipientName: String,
  role: { type: String, enum: ["participant", "judge", "mentor", "organizer", "admin"], required: true },
  place: { type: Number, default: null },   // 1–3 for winning participants
  teamName: { type: String, default: "" },
  projectTitle: { type: String, default: "" },
  // Digital seal: HMAC-SHA256 of the certificate's key fields, signed with the server secret.
  // Verification recomputes it, so an edited or forged record shows as invalid.
  signature: { type: String, default: "" },
  issuedBy: { type: String, default: "" },   // "system" (automatic) or the closing admin's email
  revoked: { type: Boolean, default: false },
  emailedAt: { type: Date, default: null },
  emailError: { type: String, default: "" },
}, { timestamps: true });

CertificateSchema.index({ hackathonId: 1, recipientEmail: 1, role: 1 }, { unique: true });

export default mongoose.model("Certificate", CertificateSchema);
