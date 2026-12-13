const test = require("node:test");
const assert = require("node:assert/strict");
const { canAccessClass, canAccessSubject } = require("../middleware/schoolAccess");

test("admins can access all school classes and subjects", () => {
  const admin = { role: "admin" };
  assert.equal(canAccessClass(admin, "Basic 4"), true);
  assert.equal(canAccessSubject(admin, "Mathematics"), true);
});

test("teachers are limited to assigned classes and subjects", () => {
  const teacher = {
    role: "teacher",
    assignedClasses: ["JHS 2"],
    assignedSubjects: ["Mathematics"],
  };
  assert.equal(canAccessClass(teacher, "JHS 2"), true);
  assert.equal(canAccessClass(teacher, "JHS 1"), false);
  assert.equal(canAccessSubject(teacher, "mathematics"), true);
  assert.equal(canAccessSubject(teacher, "English"), false);
});

test("parents cannot access school staff resources", () => {
  const parent = { role: "parent", assignedClasses: ["Basic 4"], assignedSubjects: ["Mathematics"] };
  assert.equal(canAccessClass(parent, "Basic 4"), false);
  assert.equal(canAccessSubject(parent, "Mathematics"), false);
});
