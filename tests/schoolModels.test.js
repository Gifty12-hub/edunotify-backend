const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const AcademicYear = require("../models/AcademicYear");
const Attendance = require("../models/Attendance");
const Timetable = require("../models/Timetable");

const objectId = () => new mongoose.Types.ObjectId();

test("academic years require a valid date range and enforce school-scoped uniqueness", async () => {
  const year = new AcademicYear({
    school: objectId(),
    createdBy: objectId(),
    name: "2026/2027",
    startDate: "2027-09-01",
    endDate: "2026-06-30",
  });

  await assert.rejects(year.validate(), /End date must be after start date/);
  assert.ok(AcademicYear.schema.indexes().some(([keys, options]) =>
    keys.school === 1 && keys.name === 1 && options.unique
  ));
});

test("attendance identity is unique per school, student, and date", () => {
  assert.ok(Attendance.schema.indexes().some(([keys, options]) =>
    keys.school === 1 && keys.student === 1 && keys.date === 1 && options.unique
  ));
});

test("timetable entries reject reversed time ranges", async () => {
  const timetable = new Timetable({
    school: objectId(),
    class: objectId(),
    academicYear: objectId(),
    updatedBy: objectId(),
    entries: [{
      dayOfWeek: 1,
      startTime: "10:00",
      endTime: "09:00",
      subject: objectId(),
      teacher: objectId(),
    }],
  });

  await assert.rejects(timetable.validate(), /End time must be after start time/);
});
