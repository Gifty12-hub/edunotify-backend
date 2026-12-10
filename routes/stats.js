const express = require("express");
const Student = require("../models/Student");
const Notification = require("../models/Notification");
const Result = require("../models/Results");
const School = require("../models/School");
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();
router.use(authenticate);

// GET /api/stats/organization -> school adoption data for platform admins
router.get("/organization", authorize("platform-admin"), async (req, res, next) => {
  try {
    const [total, active, inactive, plans, recent] = await Promise.all([
      School.countDocuments(),
      School.countDocuments({ isActive: true }),
      School.countDocuments({ isActive: false }),
      School.aggregate([{ $group: { _id: "$plan", count: { $sum: 1 } } }]),
      School.find().select("name region town plan isActive createdAt").sort({ createdAt: -1 }).limit(10).lean(),
    ]);
    const countByPlan = (plan) => plans.find((row) => row._id === plan)?.count || 0;

    res.json({
      schools: { total, active, inactive },
      byPlan: {
        free: countByPlan("free"),
        basic: countByPlan("basic"),
        premium: countByPlan("premium"),
      },
      recent: recent.map((school) => ({
        id: school._id.toString(),
        name: school.name,
        region: school.region,
        town: school.town,
        plan: school.plan,
        isActive: school.isActive,
        createdAt: school.createdAt,
      })),
    });
  } catch (err) { next(err); }
});

// GET /api/stats -> numbers for the dashboard
router.get("/", authorize("admin", "teacher"), async (req, res, next) => {
  try {
    const school = req.user.school;
    const [students, parents, resultsRecorded, byStatus, byChannel, recent] = await Promise.all([
      Student.countDocuments({ school }),
      Student.distinct("parent", { school }).then((ids) => ids.length),
      Result.countDocuments({ school }),
      Notification.aggregate([{ $match: { school } }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
      Notification.aggregate([{ $match: { school, status: "sent" } }, { $group: { _id: "$channel", count: { $sum: 1 } } }]),
      Notification.find({ school }).populate("student", "fullName className").sort({ createdAt: -1 }).limit(5),
    ]);
    const count = (rows, key) => rows.find((r) => r._id === key)?.count || 0;
    res.json({
      students,
      parents,
      resultsRecorded,
      notifications: {
        sent: count(byStatus, "sent"),
        failed: count(byStatus, "failed"),
        pending: count(byStatus, "pending"),
      },
      sentByChannel: { sms: count(byChannel, "sms"), whatsapp: count(byChannel, "whatsapp"), email: count(byChannel, "email") },
      recent,
    });
  } catch (err) { next(err); }
});

module.exports = router;
