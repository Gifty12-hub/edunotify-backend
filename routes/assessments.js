const express = require("express");
const Assessment = require("../models/Assessment");
const Student = require("../models/Student");
const { authenticate, authorize } = require("../middleware/auth");
const { canAccessClass, requireClassAccess, requireSubjectAccess } = require("../middleware/schoolAccess");
const { sendAndLog } = require("../services/dispatch");

const router = express.Router();
router.use(authenticate, authorize("admin", "teacher"));

router.get("/", async (req, res, next) => {
  try {
    const { className, studentId, subject } = req.query;
    const studentFilter = { school: req.user.school };
    if (className) {
      if (!requireClassAccess(req, res, className)) return;
      studentFilter.className = className;
    } else if (req.user.role === "teacher") {
      studentFilter.className = { $in: req.user.assignedClasses ?? [] };
    }
    if (studentId) studentFilter._id = studentId;

    const students = await Student.find(studentFilter).select("_id");
    const studentIds = students.map((student) => student._id);
    const filter = { school: req.user.school, student: { $in: studentIds } };
    if (subject) {
      if (!requireSubjectAccess(req, res, subject)) return;
      filter.subject = subject;
    } else if (req.user.role === "teacher") {
      filter.subject = { $in: req.user.assignedSubjects ?? [] };
    }

    const assessments = await Assessment.find(filter)
      .populate("student", "fullName className studentId schoolLevel")
      .sort({ date: -1, createdAt: -1 })
      .limit(200);
    res.json({ assessments });
  } catch (err) { next(err); }
});

router.post("/", async (req, res, next) => {
  try {
    const { studentId, subject, title, category, score, maxScore, date, term, academicYear, remarks, notifyParent = false } = req.body;
    if (!studentId || typeof subject !== "string" || !subject.trim() ||
      typeof title !== "string" ||       !title.trim() || !["assessment", "assignment", "quiz", "classwork", "homework"].includes(category) ||
      !Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0 || score < 0 || score > maxScore ||
      !date || Number.isNaN(Date.parse(date)) || !term || !academicYear || typeof notifyParent !== "boolean") {
      return res.status(400).json({ error: "Student, subject, title, type, valid score, date, term and academic year are required" });
    }

    const student = await Student.findOne({ _id: studentId, school: req.user.school }).populate("parent");
    if (!student) return res.status(404).json({ error: "Student not found" });
    if (!canAccessClass(req.user, student.className)) {
      return res.status(403).json({ error: "You do not have access to this class" });
    }
    if (!requireSubjectAccess(req, res, subject)) return;

    const assessment = await Assessment.create({
      school: req.user.school,
      student: student._id,
      subject,
      title,
      category,
      score,
      maxScore,
      date: new Date(date),
      term,
      academicYear,
      remarks,
      recordedBy: req.user._id,
    });
    await assessment.populate("student", "fullName className studentId schoolLevel");
    let notification;
    if (notifyParent) {
      notification = student.parent
        ? await sendAndLog({
          student,
          parent: student.parent,
          sentBy: req.user._id,
          message: `${student.fullName}: ${title.trim()} (${category}) in ${subject.trim()} - ${score}/${maxScore}. ${remarks?.trim() || ""}`.trim(),
          kind: "results",
          subject: `${student.fullName}: ${title.trim()}`,
        })
        : { status: "skipped", channel: null, error: "No linked parent account is available for this student." };
    }
    res.status(201).json({
      assessment,
      notification: notification
        ? { status: notification.status, channel: notification.channel, error: notification.error }
        : undefined,
    });
  } catch (err) { next(err); }
});

module.exports = router;
