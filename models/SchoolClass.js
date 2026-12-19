const mongoose = require("mongoose");

const schoolClassSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    academicYear: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    level: { type: String, required: true, trim: true, maxlength: 40 },
    homeroomTeacher: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    capacity: { type: Number, min: 1, max: 500, default: 40 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

schoolClassSchema.index({ school: 1, academicYear: 1, name: 1 }, { unique: true });
schoolClassSchema.index({ school: 1, academicYear: 1, isActive: 1 });

module.exports = mongoose.model("SchoolClass", schoolClassSchema);
