const mongoose = require("mongoose");

const medicalRecordSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, unique: true },
    allergies: { type: String, trim: true, maxlength: 2000 },
    conditions: { type: String, trim: true, maxlength: 2000 },
    medications: { type: String, trim: true, maxlength: 2000 },
    bloodGroup: { type: String, trim: true, maxlength: 10 },
    emergencyContactName: { type: String, trim: true, maxlength: 120 },
    emergencyContactPhone: { type: String, trim: true, maxlength: 40 },
    notes: { type: String, trim: true, maxlength: 4000 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("MedicalRecord", medicalRecordSchema);
