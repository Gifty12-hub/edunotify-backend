const crypto = require("crypto");
const { deflateRawSync, inflateRawSync } = require("zlib");
const PDFDocument = require("pdfkit");

const TOKEN_LIFETIME_MS = 30 * 60 * 1000;

function validateReportCard(reportCard) {
  return Boolean(
    reportCard &&
    typeof reportCard.schoolName === "string" &&
    typeof reportCard.student?.fullName === "string" &&
    typeof reportCard.student?.className === "string" &&
    typeof reportCard.term === "string" &&
    typeof reportCard.academicYear === "string" &&
    Array.isArray(reportCard.results) &&
    reportCard.results.length > 0 &&
    reportCard.results.length <= 100 &&
    reportCard.results.every((result) =>
      typeof result.subject === "string" &&
      Number.isFinite(result.score) &&
      result.score >= 0 &&
      result.score <= 100
    )
  );
}

function createReportCardFilename(reportCard) {
  const studentName = reportCard.student.fullName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  const term = reportCard.term.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase();
  const academicYear = reportCard.academicYear.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
  return `${studentName || "student"}-${term || "term"}-${academicYear || "year"}-report-card.pdf`;
}

function createReportCardPdf(reportCard) {
  if (!validateReportCard(reportCard)) {
    throw new Error("Report card data is incomplete or invalid");
  }

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 48,
      info: {
        Title: `${reportCard.student.fullName} - ${reportCard.term} report card`,
        Author: reportCard.schoolName,
      },
    });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("error", reject);
    doc.on("end", () => resolve(Buffer.concat(chunks)));

    const left = 48;
    const width = doc.page.width - 96;
    const subjectWidth = width * 0.34;
    const scoreWidth = width * 0.16;
    const remarksWidth = width - subjectWidth - scoreWidth;

    doc.fillColor("#1B3A4B").font("Helvetica-Bold").fontSize(18).text(reportCard.schoolName, left, 48, { width });
    if (reportCard.schoolLocation) {
      doc.fillColor("#64748B").font("Helvetica").fontSize(9).text(reportCard.schoolLocation, left, doc.y + 3, { width });
    }
    doc.moveDown(1.2);
    doc.fillColor("#1B3A4B").font("Helvetica-Bold").fontSize(16).text("STUDENT REPORT CARD", left, doc.y, { width, align: "center" });
    doc.moveDown(1);

    const student = reportCard.student;
    const details = [
      ["Student", student.fullName],
      ["Student ID", student.studentId || "Not recorded"],
      ["Class", student.className],
      ["Level", student.schoolLevel || "Not recorded"],
      ["Term", `${reportCard.term} ${reportCard.academicYear}`],
    ];
    details.forEach(([label, value]) => {
      const y = doc.y;
      doc.fillColor("#64748B").font("Helvetica-Bold").fontSize(9).text(`${label}:`, left, y, { width: 90 });
      doc.fillColor("#1F2937").font("Helvetica").fontSize(9).text(value, left + 90, y, { width: width - 90 });
      doc.y = y + 18;
    });
    doc.moveDown(1.2);

    const drawTableHeader = () => {
      const y = doc.y;
      doc.save().rect(left, y, width, 25).fill("#1B3A4B").restore();
      doc.fillColor("#FFFFFF").font("Helvetica-Bold").fontSize(9)
        .text("SUBJECT", left + 8, y + 8, { width: subjectWidth - 12 })
        .text("SCORE", left + subjectWidth, y + 8, { width: scoreWidth - 8, align: "right" })
        .text("TEACHER REMARKS", left + subjectWidth + scoreWidth + 8, y + 8, { width: remarksWidth - 16 });
      doc.y = y + 25;
    };

    drawTableHeader();
    reportCard.results.forEach((result) => {
      const remarks = result.remarks || "";
      const remarksHeight = remarks
        ? doc.heightOfString(remarks, { width: remarksWidth - 16, font: "Helvetica", fontSize: 9 })
        : 10;
      const rowHeight = Math.max(28, remarksHeight + 14);
      if (doc.y + rowHeight > doc.page.height - 70) {
        doc.addPage();
        drawTableHeader();
      }
      const y = doc.y;
      doc.fillColor("#1F2937").font("Helvetica").fontSize(9)
        .text(result.subject, left + 8, y + 8, { width: subjectWidth - 12 })
        .text(`${result.score}%`, left + subjectWidth, y + 8, { width: scoreWidth - 8, align: "right" })
        .text(remarks || "-", left + subjectWidth + scoreWidth + 8, y + 8, { width: remarksWidth - 16 });
      doc.moveTo(left, y + rowHeight).lineTo(left + width, y + rowHeight).strokeColor("#D9E1E5").stroke();
      doc.y = y + rowHeight;
    });

    const average = reportCard.results.reduce((total, result) => total + result.score, 0) / reportCard.results.length;
    doc.moveDown(1.2);
    doc.fillColor("#1B3A4B").font("Helvetica-Bold").fontSize(11)
      .text(`Average: ${average.toFixed(1)}%`, left, doc.y, { width });
    doc.fillColor("#64748B").font("Helvetica").fontSize(8)
      .text(`Generated ${new Date().toLocaleDateString("en-GB")}`, left, doc.y + 18, { width });
    doc.end();
  });
}

function encryptionKey() {
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is required to secure report card links");
  return crypto.createHash("sha256").update(process.env.JWT_SECRET).digest();
}

function createReportCardToken(reportCard, now = Date.now()) {
  if (!validateReportCard(reportCard)) throw new Error("Report card data is incomplete or invalid");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const payload = deflateRawSync(Buffer.from(JSON.stringify({ expiresAt: now + TOKEN_LIFETIME_MS, reportCard })));
  const encrypted = Buffer.concat([cipher.update(payload), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

function readReportCardToken(token, now = Date.now()) {
  if (typeof token !== "string" || token.length > 16000) return null;
  const bytes = Buffer.from(token, "base64url");
  if (bytes.length < 29) return null;
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const encryptedPayload = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
    const decoded = JSON.parse(inflateRawSync(encryptedPayload).toString("utf8"));
    if (!Number.isFinite(decoded.expiresAt) || decoded.expiresAt <= now || !validateReportCard(decoded.reportCard)) return null;
    return decoded.reportCard;
  } catch {
    return null;
  }
}

function createReportCardUrl(reportCard) {
  if (!process.env.PUBLIC_API_URL) throw new Error("PUBLIC_API_URL is required for WhatsApp report-card delivery");
  const base = new URL(process.env.PUBLIC_API_URL);
  if (base.protocol !== "https:") throw new Error("PUBLIC_API_URL must use HTTPS for WhatsApp report-card delivery");
  const token = createReportCardToken(reportCard);
  return new URL(`/api/report-cards/${token}`, base).toString();
}

module.exports = {
  createReportCardFilename,
  createReportCardPdf,
  createReportCardToken,
  readReportCardToken,
  createReportCardUrl,
};
