const Notification = require("../models/Notification");
const { deliverToParent, sendWhatsAppDocument } = require("./notify");
const { createReportCardFilename } = require("./reportCard");

/**
 * Logs a notification as "pending", tries to deliver it, then records
 * "sent" or "failed" (with the reason). Never throws for delivery
 * problems, so a bulk send keeps going if one parent fails.
 */
async function sendAndLog({ student, parent, sentBy, message, kind = "message", subject, language, aiGenerated = false }) {
  const notification = await Notification.create({
    school: student.school,
    student: student._id,
    parent: parent._id,
    sentBy,
    message,
    kind,
    language,
    aiGenerated,
    channel: parent.preferredChannel || "sms",
    status: "pending",
  });

  try {
    const out = await deliverToParent(parent, { message, subject });
    notification.channel = out.channel;
    notification.providerId = out.providerId;
    notification.error = out.note;
    notification.status = "sent";
  } catch (err) {
    notification.status = "failed";
    notification.error = err.message;
  }
  await notification.save();
  return notification;
}

async function sendReportCardAndLog({ student, parent, sentBy, reportCard, pdfBuffer }) {
  const filename = createReportCardFilename(reportCard);
  const message = `${reportCard.schoolName}: ${student.fullName}'s ${reportCard.term} ${reportCard.academicYear} report card. See the attached PDF.`;
  const notification = await Notification.create({
    school: student.school,
    student: student._id,
    parent: parent._id,
    sentBy,
    message,
    kind: "results",
    channel: "whatsapp",
    status: "pending",
  });

  try {
    const result = await sendWhatsAppDocument({
      phone: parent.phone,
      buffer: pdfBuffer,
      filename,
      caption: message,
      message,
      reportCard,
    });
    notification.providerId = result.providerId;
    notification.status = "sent";
  } catch (err) {
    notification.status = "failed";
    notification.error = err.message;
  }
  await notification.save();
  return notification;
}

module.exports = { sendAndLog, sendReportCardAndLog };
