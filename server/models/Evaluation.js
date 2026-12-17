import mongoose from "mongoose";

const EvaluationSchema = new mongoose.Schema({
  submissionId: { type: String, required: true },
  judgeName: { type: String, default: "" }, // snapshot, so results stay readable whatever happens to the account
  judgeEmail: { type: String, required: true, lowercase: true },
  innovation: Number,
  design: Number,
  functionality: Number,
  feedback: String,
  scores: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true });

EvaluationSchema.index({ submissionId: 1, judgeEmail: 1 }, { unique: true }); // one evaluation per judge per submission

export default mongoose.model("Evaluation", EvaluationSchema);
