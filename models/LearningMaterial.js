const mongoose = require("mongoose");

const learningMaterialSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    class: { type: mongoose.Schema.Types.ObjectId, ref: "SchoolClass", required: true },
    subject: { type: mongoose.Schema.Types.ObjectId, ref: "Subject", required: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 2000 },
    fileUrl: { type: String, required: true, trim: true, maxlength: 2048 },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

learningMaterialSchema.index({ school: 1, class: 1, subject: 1, createdAt: -1 });

module.exports = mongoose.model("LearningMaterial", learningMaterialSchema);
