const mongoose = require("mongoose");

const assignmentSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    class: { type: mongoose.Schema.Types.ObjectId, ref: "SchoolClass", required: true },
    subject: { type: mongoose.Schema.Types.ObjectId, ref: "Subject", required: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 5000 },
    dueAt: { type: Date, required: true },
    status: { type: String, enum: ["draft", "published", "closed"], default: "published" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

assignmentSchema.index({ school: 1, class: 1, dueAt: 1 });

module.exports = mongoose.model("Assignment", assignmentSchema);
