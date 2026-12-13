const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createReportCardFilename,
  createReportCardPdf,
  createReportCardToken,
  createReportCardUrl,
  readReportCardToken,
} = require("../services/reportCard");

const reportCard = {
  schoolName: "Example School",
  student: {
    fullName: "Ama Mensah",
    studentId: "EDU-001",
    className: "JHS 2",
    schoolLevel: "JHS",
  },
  term: "Term 1",
  academicYear: "2025/2026",
  results: [
    { subject: "Mathematics", score: 87, remarks: "Good progress" },
    { subject: "English Language", score: 92 },
  ],
};

test("generates a PDF report card from saved term scores", async () => {
  const pdf = await createReportCardPdf(reportCard);
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.match(createReportCardFilename(reportCard), /ama-mensah-term-1-2025-2026-report-card\.pdf/);
});

test("temporary report-card tokens are encrypted, tamper resistant, and expire", () => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-jwt-secret";
  const now = 1_000_000;

  try {
    const token = createReportCardToken(reportCard, now);
    assert.deepEqual(readReportCardToken(token, now), reportCard);
    assert.equal(readReportCardToken(token, now + 30 * 60 * 1000), null);

    const bytes = Buffer.from(token, "base64url");
    bytes[bytes.length - 1] ^= 1;
    assert.equal(readReportCardToken(bytes.toString("base64url"), now), null);
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("Twilio report-card links use a configured HTTPS backend origin", () => {
  const previousSecret = process.env.JWT_SECRET;
  const previousApiUrl = process.env.PUBLIC_API_URL;
  process.env.JWT_SECRET = "test-jwt-secret";
  process.env.PUBLIC_API_URL = "https://api.example.test";

  try {
    const url = new URL(createReportCardUrl(reportCard));
    assert.equal(url.origin, "https://api.example.test");
    assert.equal(url.pathname.startsWith("/api/report-cards/"), true);
    assert.deepEqual(readReportCardToken(url.pathname.split("/").pop()), reportCard);
    process.env.PUBLIC_API_URL = "http://api.example.test";
    assert.throws(() => createReportCardUrl(reportCard), /must use HTTPS/);
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    if (previousApiUrl === undefined) delete process.env.PUBLIC_API_URL;
    else process.env.PUBLIC_API_URL = previousApiUrl;
  }
});
