const mongoose = require("mongoose");

const assignmentSubmissionSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    assignment: { type: mongoose.Schema.Types.ObjectId, ref: "Assignment", required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
    submittedAt: { type: Date, default: Date.now },
    fileUrl: { type: String, trim: true, maxlength: 2048 },
    score: { type: Number, min: 0 },
    feedback: { type: String, trim: true, maxlength: 5000 },
    status: { type: String, enum: ["submitted", "graded", "returned"], default: "submitted" },
    gradedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

assignmentSubmissionSchema.index({ school: 1, assignment: 1, student: 1 }, { unique: true });

module.exports = mongoose.model("AssignmentSubmission", assignmentSubmissionSchema);
