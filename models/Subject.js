const mongoose = require("mongoose");

const subjectSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    code: { type: String, trim: true, uppercase: true, maxlength: 20 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

subjectSchema.index({ school: 1, name: 1 }, { unique: true });
subjectSchema.index(
  { school: 1, code: 1 },
  { unique: true, partialFilterExpression: { code: { $type: "string" } } }
);

module.exports = mongoose.model("Subject", subjectSchema);
