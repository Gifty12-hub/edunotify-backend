const crypto = require("crypto");
const express = require("express");
const mongoose = require("mongoose");
const PaymentAttempt = require("../models/PaymentAttempt");
const SchoolFee = require("../models/SchoolFee");
const Student = require("../models/Student");
const paystack = require("../services/paystack");
const { authenticate, authorize } = require("../middleware/auth");

const router = express.Router();
const toPesewas = (amount) => Math.round(amount * 100);
const fromPesewas = (amount) => Number((amount / 100).toFixed(2));

async function settleSuccessfulPayment(reference, amount, currency) {
  const session = await mongoose.startSession();
  let settledAttempt = null;
  try {
    await session.withTransaction(async () => {
      const attempt = await PaymentAttempt.findOne({ reference }).session(session);
      if (!attempt) throw new Error("Payment reference not found");
      if (attempt.status === "paid") {
        settledAttempt = attempt;
        return;
      }
      if (attempt.status !== "pending" || attempt.amount !== amount || attempt.currency !== currency) {
        throw new Error("Payment details do not match the school fee");
      }

      const paymentAmount = fromPesewas(attempt.amount);
      const fee = await SchoolFee.findOneAndUpdate(
        {
          _id: attempt.fee,
          school: attempt.school,
          $or: [
            { activePaymentReference: reference },
            { activePaymentReference: { $exists: false } },
          ],
          $expr: { $lte: [{ $add: ["$paidAmount", paymentAmount] }, "$amount"] },
        },
        {
          $inc: { paidAmount: paymentAmount },
          $unset: { activePaymentReference: 1 },
          $push: {
            payments: {
              amount: paymentAmount,
              method: "paystack",
              reference,
              providerReference: reference,
              paidAt: new Date(),
            },
          },
        },
        { new: true, session }
      );
      if (!fee) throw new Error("The school fee balance changed; contact the school administrator");

      attempt.status = "paid";
      attempt.paidAt = new Date();
      await attempt.save({ session });
      settledAttempt = attempt;
    });
    return settledAttempt;
  } finally {
    await session.endSession();
  }
}

async function markPaymentFailed(reference) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const attempt = await PaymentAttempt.findOne({ reference, status: "pending" }).session(session);
      if (!attempt) return;
      attempt.status = "failed";
      await attempt.save({ session });
      await SchoolFee.updateOne(
        { _id: attempt.fee, activePaymentReference: reference },
        { $unset: { activePaymentReference: 1 } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }
}

router.get("/", authenticate, authorize("admin"), async (req, res, next) => {
  try {
    const fees = await SchoolFee.find({ school: req.user.school })
      .populate("student", "fullName studentId className schoolLevel")
      .sort({ createdAt: -1 });
    res.json({ fees });
  } catch (err) { next(err); }
});

router.post("/", authenticate, authorize("admin"), async (req, res, next) => {
  try {
    const { studentId, title, amount, academicYear, term, dueDate } = req.body;
    if (!studentId || typeof title !== "string" || !title.trim() ||
      !Number.isFinite(amount) || amount <= 0 || toPesewas(amount) < 1 ||
      typeof academicYear !== "string" || !academicYear.trim() ||
      (dueDate && Number.isNaN(Date.parse(dueDate)))) {
      return res.status(400).json({ error: "Student, fee name, positive amount, and academic year are required" });
    }
    const student = await Student.findOne({ _id: studentId, school: req.user.school });
    if (!student) return res.status(404).json({ error: "Student not found" });
    const fee = await SchoolFee.create({
      school: req.user.school,
      student: student._id,
      title: title.trim(),
      amount: fromPesewas(toPesewas(amount)),
      academicYear: academicYear.trim(),
      term: typeof term === "string" ? term.trim() : undefined,
      dueDate: dueDate ? new Date(dueDate) : undefined,
      createdBy: req.user._id,
    });
    await fee.populate("student", "fullName studentId className schoolLevel");
    res.status(201).json({ fee });
  } catch (err) { next(err); }
});

router.post("/:feeId/payments", authenticate, authorize("admin"), async (req, res, next) => {
  try {
    const { amount, method, reference } = req.body;
    if (!Number.isFinite(amount) || amount <= 0 || toPesewas(amount) < 1 ||
      !["cash", "bank", "mobile_money"].includes(method) ||
      (reference !== undefined && typeof reference !== "string")) {
      return res.status(400).json({ error: "Enter a positive amount and choose cash, bank, or mobile money" });
    }
    const roundedAmount = fromPesewas(toPesewas(amount));
    const fee = await SchoolFee.findOneAndUpdate(
      {
        _id: req.params.feeId,
        school: req.user.school,
        activePaymentReference: { $exists: false },
        $expr: { $lte: [{ $add: ["$paidAmount", roundedAmount] }, "$amount"] },
      },
      {
        $inc: { paidAmount: roundedAmount },
        $push: {
          payments: {
            amount: roundedAmount,
            method,
            reference: reference?.trim(),
            paidAt: new Date(),
            recordedBy: req.user._id,
          },
        },
      },
      { new: true }
    ).populate("student", "fullName studentId className schoolLevel");
    if (!fee) {
      const existingFee = await SchoolFee.findOne({ _id: req.params.feeId, school: req.user.school })
        .select("activePaymentReference");
      if (!existingFee) return res.status(404).json({ error: "Fee not found" });
      if (existingFee.activePaymentReference) {
        return res.status(409).json({ error: "An online payment is being processed for this fee. Wait for it to complete before recording another payment." });
      }
      return res.status(409).json({ error: "Payment exceeds the outstanding fee balance" });
    }
    res.status(201).json({ fee });
  } catch (err) { next(err); }
});

router.post("/:feeId/checkout", authenticate, authorize("parent"), async (req, res, next) => {
  try {
    const fee = await SchoolFee.findOne({ _id: req.params.feeId, school: req.user.school })
      .populate("student", "parent fullName");
    if (!fee || !fee.student.parent || !req.user.parentProfile ||
      fee.student.parent.toString() !== req.user.parentProfile.toString()) {
      return res.status(404).json({ error: "Fee not found" });
    }
    const outstanding = toPesewas(fee.amount - fee.paidAmount);
    if (outstanding <= 0) return res.status(409).json({ error: "This fee has already been paid" });
    if (!req.user.email) return res.status(400).json({ error: "Add an email address to your parent account before paying online" });
    if (!process.env.PAYSTACK_CALLBACK_URL) {
      return res.status(503).json({ error: "Online payment return URL is not configured" });
    }

    let attempt;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const currentFee = await SchoolFee.findOne({ _id: fee._id, school: req.user.school }).session(session);
        if (!currentFee) {
          const error = new Error("Fee not found");
          error.status = 404;
          throw error;
        }
        const currentOutstanding = toPesewas(currentFee.amount - currentFee.paidAmount);
        if (currentOutstanding <= 0) {
          const error = new Error("This fee has already been paid");
          error.status = 409;
          throw error;
        }

        let currentAttempt = await PaymentAttempt.findOne({ fee: currentFee._id, status: "pending" }).session(session);
        if (currentAttempt && (
          currentAttempt.parent.toString() !== req.user._id.toString() ||
          currentAttempt.amount !== currentOutstanding
        )) {
          const error = new Error("A payment is already being processed for this fee. Refresh your fees shortly.");
          error.status = 409;
          throw error;
        }
        if (!currentAttempt) {
          currentAttempt = new PaymentAttempt({
            school: req.user.school,
            fee: currentFee._id,
            parent: req.user._id,
            reference: `edu_${crypto.randomBytes(18).toString("hex")}`,
            amount: currentOutstanding,
            currency: "GHS",
          });
        }

        const feeLock = await SchoolFee.updateOne(
          {
            _id: currentFee._id,
            school: req.user.school,
            $or: [
              { activePaymentReference: { $exists: false } },
              { activePaymentReference: currentAttempt.reference },
            ],
            $expr: { $lte: [{ $add: ["$paidAmount", fromPesewas(currentAttempt.amount)] }, "$amount"] },
          },
          { $set: { activePaymentReference: currentAttempt.reference } },
          { session }
        );
        if (feeLock.matchedCount !== 1) {
          const error = new Error("A payment is already being processed for this fee. Refresh your fees shortly.");
          error.status = 409;
          throw error;
        }
        if (currentAttempt.isNew) await currentAttempt.save({ session });
        attempt = currentAttempt;
      });
    } finally {
      await session.endSession();
    }
    const checkout = await paystack.initializeTransaction({
      email: req.user.email,
      amount: attempt.amount,
      reference: attempt.reference,
      callbackUrl: process.env.PAYSTACK_CALLBACK_URL,
      metadata: {
        feeId: fee._id.toString(),
        studentName: fee.student.fullName,
        schoolId: req.user.school.toString(),
      },
    });
    res.json({ authorizationUrl: checkout.authorization_url, reference: attempt.reference });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: "A payment is already being processed for this fee" });
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

router.get("/verify", authenticate, authorize("parent"), async (req, res, next) => {
  try {
    const { reference } = req.query;
    if (typeof reference !== "string" || !reference) return res.status(400).json({ error: "Payment reference is required" });
    const attempt = await PaymentAttempt.findOne({ reference, parent: req.user._id });
    if (!attempt) return res.status(404).json({ error: "Payment reference not found" });
    if (attempt.status === "paid") return res.json({ status: "paid" });

    const verification = await paystack.verifyTransaction(reference);
    if (verification.reference !== reference) return res.status(400).json({ error: "Paystack returned a different payment reference" });
    if (verification.status === "failed") {
      await markPaymentFailed(reference);
      return res.json({ status: "failed" });
    }
    if (verification.status !== "success") return res.json({ status: "pending" });
    const settled = await settleSuccessfulPayment(reference, verification.amount, verification.currency);
    res.json({ status: settled.status });
  } catch (err) { next(err); }
});

router.post("/paystack/webhook", async (req, res, next) => {
  try {
    try {
      paystack.getSecretKey();
    } catch {
      return res.status(503).json({ error: "Paystack webhook is not configured" });
    }
    if (!paystack.hasValidWebhookSignature(req.rawBody, req.headers["x-paystack-signature"])) {
      return res.status(401).json({ error: "Invalid Paystack signature" });
    }
    const event = req.body;
    if (event?.event === "charge.failed" && typeof event.data?.reference === "string") {
      await markPaymentFailed(event.data.reference);
      return res.sendStatus(200);
    }
    if (event?.event !== "charge.success") return res.sendStatus(200);
    const data = event.data;
    if (!data?.reference || !Number.isInteger(data.amount) || data.status !== "success") {
      return res.status(400).json({ error: "Invalid successful payment event" });
    }
    await settleSuccessfulPayment(data.reference, data.amount, data.currency);
    res.sendStatus(200);
  } catch (err) {
    if (err.message === "Payment reference not found") return res.sendStatus(200);
    next(err);
  }
});

module.exports = router;
