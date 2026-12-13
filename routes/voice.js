const express = require("express");
const Student = require("../models/Student");
const Notification = require("../models/Notification");
const { authenticate, authorize } = require("../middleware/auth");
const { chatLimiter } = require("../middleware/limits");
const { spokenAudio } = require("../services/voice");
const { canAccessClass } = require("../middleware/schoolAccess");

const router = express.Router();
router.use(authenticate);
const MAX_SPEECH_LENGTH = 2000;
const LANGUAGES = ["en", "tw", "ga", "ee", "dag"];

function sendAudio(res, { audio, text, language }) {
  res.set({
    "Content-Type": "audio/wav",
    "X-Spoken-Text": encodeURIComponent(text),
    "X-Spoken-Language": language,
    "Cache-Control": "private, max-age=300",
  });
  res.send(audio);
}

const fail = (res, err) => res.status(err.status || 500).json({ error: err.message });

// POST /api/voice/speak { text, language? }
// Returns speech audio for authenticated chat clients.
router.post("/speak", chatLimiter, async (req, res) => {
  const { text, language = "en" } = req.body || {};
  if (typeof text !== "string" || !text.trim() || text.trim().length > MAX_SPEECH_LENGTH) {
    return res.status(400).json({ error: `text must be a non-empty string of at most ${MAX_SPEECH_LENGTH} characters` });
  }
  if (!LANGUAGES.includes(language)) {
    return res.status(400).json({ error: `language must be one of: ${LANGUAGES.join(", ")}` });
  }
  try {
    sendAudio(res, await spokenAudio({
      text: text.trim(), textLanguage: language, targetLanguage: language,
    }));
  } catch (err) { fail(res, err); }
});

// POST /api/voice/preview  { studentId, text }   (staff)
// Lets a teacher hear a message in the parent's language before sending.
router.post("/preview", authorize("admin", "teacher"), async (req, res) => {
  try {
    const { studentId, text } = req.body;
    if (!studentId || !text || !text.trim()) return res.status(400).json({ error: "studentId and text are required" });
    const student = await Student.findOne({ _id: studentId, school: req.user.school }).populate("parent");
    if (!student) return res.status(404).json({ error: "Student not found" });
    if (!canAccessClass(req.user, student.className)) return res.status(403).json({ error: "You do not have access to this class" });
    sendAudio(res, await spokenAudio({
      text: text.trim(), textLanguage: "en", targetLanguage: student.parent.preferredLanguage || "en",
    }));
  } catch (err) { fail(res, err); }
});

// GET /api/voice/notification/:id   (staff of the school, or the parent it was sent to)
router.get("/notification/:id", authorize("admin", "teacher", "parent"), async (req, res) => {
  try {
    const filter = req.user.role === "parent"
      ? { _id: req.params.id, parent: req.user.parentProfile }
      : { _id: req.params.id, school: req.user.school };
    if (req.user.role === "teacher") {
      const studentIds = await Student.distinct("_id", {
        school: req.user.school,
        className: { $in: req.user.assignedClasses ?? [] },
      });
      filter.student = { $in: studentIds };
    }
    const notification = await Notification.findOne(filter).populate("parent");
    if (!notification) return res.status(404).json({ error: "Message not found" });
    sendAudio(res, await spokenAudio({
      text: notification.message,
      textLanguage: notification.language || "en",
      targetLanguage: notification.parent.preferredLanguage || "en",
    }));
  } catch (err) { fail(res, err); }
});

module.exports = router;
