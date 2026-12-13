const express = require("express");
const Announcement = require("../models/Announcement");
const Student = require("../models/Student");
const { authenticate, authorize } = require("../middleware/auth");
const { sendAndLog } = require("../services/dispatch");
const ai = require("../services/ai");

const router = express.Router();
router.use(authenticate, authorize("admin"));

router.get("/", async (req, res, next) => {
  try {
    const announcements = await Announcement.find({ school: req.user.school })
      .populate("createdBy", "fullName")
      .sort({ createdAt: -1 })
      .limit(100);
    res.json({ announcements });
  } catch (err) { next(err); }
});

router.post("/", async (req, res, next) => {
  try {
    const { title, message, className, translate = false } = req.body;
    if (typeof title !== "string" || !title.trim() ||
      typeof message !== "string" || !message.trim() ||
      (className !== undefined && typeof className !== "string") ||
      typeof translate !== "boolean") {
      return res.status(400).json({ error: "Provide a title, message, optional class, and valid translation setting" });
    }

    const studentFilter = { school: req.user.school };
    if (typeof className === "string" && className.trim()) studentFilter.className = className.trim();
    const students = await Student.find(studentFilter).populate("parent");
    if (!students.length) return res.status(404).json({ error: "No students found for this announcement" });

    const announcement = await Announcement.create({
      school: req.user.school,
      title: title.trim(),
      message: message.trim(),
      className: studentFilter.className,
      createdBy: req.user._id,
    });
    const translations = new Map();
    let sent = 0;
    let failed = 0;
    const notifiedParents = new Set();
    for (const student of students) {
      if (!student.parent) continue;
      const parentId = student.parent._id.toString();
      if (notifiedParents.has(parentId)) continue;
      notifiedParents.add(parentId);

      let localized = `${announcement.title}: ${announcement.message}`;
      let translated = false;
      const language = student.parent.preferredLanguage || "en";
      if (translate && language !== "en" && ai.isConfigured()) {
        if (!translations.has(language)) {
          try {
            translations.set(language, await ai.translateMessage(localized, language));
          } catch (err) {
            console.error("Announcement translation failed:", err.message);
            translations.set(language, null);
          }
        }
        const translation = translations.get(language);
        if (translation) {
          localized = translation;
          translated = true;
        }
      }

      const notification = await sendAndLog({
        student,
        parent: student.parent,
        sentBy: req.user._id,
        message: localized,
        kind: "broadcast",
        language: translated ? language : "en",
        aiGenerated: translated,
      });
      if (notification.status === "sent") sent += 1;
      else failed += 1;
    }

    announcement.delivery = { sent, failed };
    await announcement.save();
    res.status(201).json({ announcement });
  } catch (err) { next(err); }
});

module.exports = router;
