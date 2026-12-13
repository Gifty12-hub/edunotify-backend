const mongoose = require("mongoose");

const feePaymentSchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true, min: 0.01 },
    method: { type: String, enum: ["cash", "bank", "mobile_money", "paystack"], required: true },
    reference: { type: String, trim: true },
    paidAt: { type: Date, required: true, default: Date.now },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    providerReference: { type: String },
  },
  { _id: false }
);

const schoolFeeSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, index: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    amount: { type: Number, required: true, min: 0.01 },
    paidAmount: { type: Number, required: true, default: 0, min: 0 },
    currency: { type: String, enum: ["GHS"], default: "GHS" },
    academicYear: { type: String, required: true, trim: true, maxlength: 20 },
    term: { type: String, trim: true, maxlength: 30 },
    dueDate: { type: Date },
    payments: { type: [feePaymentSchema], default: [] },
    activePaymentReference: { type: String },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

schoolFeeSchema.virtual("balance").get(function () {
  return Math.max(0, Number((this.amount - this.paidAmount).toFixed(2)));
});
schoolFeeSchema.virtual("status").get(function () {
  if (this.paidAmount >= this.amount) return "paid";
  return this.paidAmount > 0 ? "partial" : "unpaid";
});
schoolFeeSchema.set("toJSON", { virtuals: true });
schoolFeeSchema.set("toObject", { virtuals: true });

module.exports = mongoose.model("SchoolFee", schoolFeeSchema);
