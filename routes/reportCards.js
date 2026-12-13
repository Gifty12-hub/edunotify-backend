const express = require("express");
const { createReportCardFilename, createReportCardPdf, readReportCardToken } = require("../services/reportCard");

const router = express.Router();

router.get("/:token", async (req, res, next) => {
  try {
    const reportCard = readReportCardToken(req.params.token);
    if (!reportCard) return res.status(404).json({ error: "Report card link is invalid or has expired" });
    const pdf = await createReportCardPdf(reportCard);
    res.set({
      "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="${createReportCardFilename(reportCard)}"`,
      "Content-Type": "application/pdf",
      "X-Content-Type-Options": "nosniff",
    });
    res.send(pdf);
  } catch (err) { next(err); }
});

module.exports = router;
