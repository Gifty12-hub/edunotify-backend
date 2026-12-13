const mongoose = require("mongoose");

const paymentAttemptSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    fee: { type: mongoose.Schema.Types.ObjectId, ref: "SchoolFee", required: true },
    parent: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    reference: { type: String, required: true, unique: true },
    amount: { type: Number, required: true, min: 1 },
    currency: { type: String, enum: ["GHS"], required: true },
    status: { type: String, enum: ["pending", "paid", "failed"], default: "pending" },
    paidAt: { type: Date },
  },
  { timestamps: true }
);

paymentAttemptSchema.index(
  { fee: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: "pending" } }
);

module.exports = mongoose.model("PaymentAttempt", paymentAttemptSchema);
