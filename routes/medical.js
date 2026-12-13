const express = require("express");
const MedicalRecord = require("../models/MedicalRecord");
const Student = require("../models/Student");
const { authenticate, authorize } = require("../middleware/auth");
const { canAccessClass, requireClassAccess } = require("../middleware/schoolAccess");

const router = express.Router();
router.use(authenticate, authorize("admin", "teacher"));

router.get("/", async (req, res, next) => {
  try {
    const filter = { school: req.user.school };
    if (req.query.className) {
      if (!requireClassAccess(req, res, req.query.className)) return;
      filter.className = req.query.className;
    } else if (req.user.role === "teacher") {
      filter.className = { $in: req.user.assignedClasses ?? [] };
    }

    const students = await Student.find(filter)
      .select("_id fullName studentId className schoolLevel")
      .sort("className fullName");
    const records = await MedicalRecord.find({
      school: req.user.school,
      student: { $in: students.map((student) => student._id) },
    }).populate("updatedBy", "fullName");
    const byStudent = new Map(records.map((record) => [record.student.toString(), record]));
    res.json({
      records: students.map((student) => ({
        student,
        record: byStudent.get(student._id.toString()) ?? null,
      })),
    });
  } catch (err) { next(err); }
});

router.put("/:studentId", authorize("admin"), async (req, res, next) => {
  try {
    const student = await Student.findOne({ _id: req.params.studentId, school: req.user.school });
    if (!student) return res.status(404).json({ error: "Student not found" });
    const fields = [
      "allergies", "conditions", "medications", "bloodGroup",
      "emergencyContactName", "emergencyContactPhone", "notes",
    ];
    const update = Object.fromEntries(
      fields.filter((field) => req.body[field] !== undefined).map((field) => [field, req.body[field]])
    );
    const record = await MedicalRecord.findOneAndUpdate(
      { school: req.user.school, student: student._id },
      { $set: { ...update, updatedBy: req.user._id } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    ).populate("updatedBy", "fullName");
    res.json({ record });
  } catch (err) { next(err); }
});

router.get("/:studentId", async (req, res, next) => {
  try {
    const student = await Student.findOne({ _id: req.params.studentId, school: req.user.school })
      .select("_id fullName className");
    if (!student) return res.status(404).json({ error: "Student not found" });
    if (!canAccessClass(req.user, student.className)) return res.status(403).json({ error: "You do not have access to this class" });
    const record = await MedicalRecord.findOne({ school: req.user.school, student: student._id })
      .populate("updatedBy", "fullName");
    res.json({ record });
  } catch (err) { next(err); }
});

module.exports = router;
