const mongoose = require("mongoose");

const assessmentSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
    subject: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    category: { type: String, enum: ["assessment", "assignment", "quiz", "classwork", "homework"], required: true },
    score: { type: Number, required: true, min: 0 },
    maxScore: { type: Number, required: true, min: 0.01 },
    date: { type: Date, required: true },
    term: { type: String, required: true, trim: true },
    academicYear: { type: String, required: true, trim: true },
    remarks: { type: String, trim: true },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

assessmentSchema.index({ school: 1, student: 1, date: -1 });

module.exports = mongoose.model("Assessment", assessmentSchema);
