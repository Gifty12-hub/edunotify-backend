const express = require("express");
const Student = require("../models/Student");
const Parent = require("../models/Parent");
const { authenticate, authorize } = require("../middleware/auth");
const { canAccessClass } = require("../middleware/schoolAccess");

const router = express.Router();
const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));
const PARENT_FIELDS = ["fullName", "phone", "email", "preferredLanguage", "preferredChannel"];
router.use(authenticate, authorize("admin", "teacher"));

router.get("/", async (req, res, next) => {
  try {
    const filter = { school: req.user.school };
    if (req.user.role === "teacher") filter.className = { $in: req.user.assignedClasses ?? [] };
    res.json({ students: await Student.find(filter).populate("parent").sort("fullName") });
  }
  catch (err) { next(err); }
});

router.post("/", authorize("admin"), async (req, res, next) => {
  try {
    const { fullName, studentId, className, schoolLevel, parentId, parent } = req.body;
    if (typeof fullName !== "string" || !fullName.trim() ||
      typeof studentId !== "string" || !studentId.trim() ||
      typeof className !== "string" || !className.trim() ||
      !["Basic", "JHS", "SHS"].includes(schoolLevel) || (!parentId && !parent)) {
      return res.status(400).json({ error: "fullName, studentId, className, schoolLevel, and parent details are required" });
    }
    const normalizedStudentId = studentId.trim().toUpperCase();
    if (await Student.exists({ school: req.user.school, studentId: normalizedStudentId })) {
      return res.status(409).json({ error: "That student ID is already in use at this school" });
    }
    const schoolParentIds = await Student.distinct("parent", { school: req.user.school });
    const parentRecord = parentId
      ? await Parent.findOne({ _id: { $in: schoolParentIds, $eq: parentId } })
      : await Parent.create(pick(parent, PARENT_FIELDS));
    if (!parentRecord) return res.status(404).json({ error: "Parent not found" });
    const student = await Student.create({
      school: req.user.school,
      fullName: fullName.trim(),
      studentId: normalizedStudentId,
      className: className.trim(),
      schoolLevel,
      parent: parentRecord._id,
    });
    res.status(201).json({ student: await student.populate("parent") });
  } catch (err) { next(err); }
});

router.get("/:id", async (req, res, next) => {
  try {
    const student = await Student.findOne({ _id: req.params.id, school: req.user.school }).populate("parent");
    if (!student) return res.status(404).json({ error: "Student not found" });
    if (!canAccessClass(req.user, student.className)) return res.status(403).json({ error: "You do not have access to this class" });
    res.json({ student });
  } catch (err) { next(err); }
});

router.patch("/:id", authorize("admin", "teacher"), async (req, res, next) => {
  try {
    const current = await Student.findOne({ _id: req.params.id, school: req.user.school });
    if (!current) return res.status(404).json({ error: "Student not found" });
    if (!canAccessClass(req.user, current.className) || (req.body.className && !canAccessClass(req.user, req.body.className))) {
      return res.status(403).json({ error: "You do not have access to this class" });
    }
    const updates = pick(req.body, ["fullName", "studentId", "className", "schoolLevel"]);
    for (const field of ["fullName", "studentId", "className"]) {
      if (field in updates && (typeof updates[field] !== "string" || !updates[field].trim())) {
        return res.status(400).json({ error: `${field} cannot be empty` });
      }
    }
    if (typeof updates.studentId === "string") {
      updates.studentId = updates.studentId.trim().toUpperCase();
      const duplicate = await Student.exists({
        school: req.user.school,
        studentId: updates.studentId,
        _id: { $ne: current._id },
      });
      if (duplicate) return res.status(409).json({ error: "That student ID is already in use at this school" });
    }
    const student = await Student.findByIdAndUpdate(
      current._id,
      updates,
      { new: true, runValidators: true }
    ).populate("parent");
    if (!student) return res.status(404).json({ error: "Student not found" });
    res.json({ student });
  } catch (err) { next(err); }
});

router.delete("/:id", authorize("admin"), async (req, res, next) => {
  try {
    const student = await Student.findOneAndDelete({ _id: req.params.id, school: req.user.school });
    if (!student) return res.status(404).json({ error: "Student not found" });
    res.status(204).send();
  } catch (err) { next(err); }
});

module.exports = router;