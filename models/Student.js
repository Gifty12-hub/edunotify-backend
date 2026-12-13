const mongoose = require("mongoose");

const studentSchema = new mongoose.Schema(
  {
    school: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "School",
      required: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    studentId: {
      type: String,
      trim: true,
    },
    className: {
      type: String,
      required: true,
      trim: true,
    },
    schoolLevel: {
      type: String,
      enum: ["Basic", "JHS", "SHS"],
      required: true,
    },
    parent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Parent",
      required: true,
    },
  },
  { timestamps: true }
);

studentSchema.index(
  { school: 1, studentId: 1 },
  { unique: true, partialFilterExpression: { studentId: { $type: "string" } } }
);

module.exports = mongoose.model("Student", studentSchema);