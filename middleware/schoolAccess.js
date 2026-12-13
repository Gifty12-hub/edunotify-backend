function canAccessClass(user, className) {
  return user.role === "admin" || (
    user.role === "teacher" &&
    Array.isArray(user.assignedClasses) &&
    user.assignedClasses.includes(className)
  );
}

function canAccessSubject(user, subject) {
  return user.role === "admin" || (
    user.role === "teacher" &&
    Array.isArray(user.assignedSubjects) &&
    user.assignedSubjects.some((assigned) => assigned.toLowerCase() === subject.toLowerCase())
  );
}

function requireClassAccess(req, res, className) {
  if (canAccessClass(req.user, className)) return true;
  res.status(403).json({ error: "You do not have access to this class" });
  return false;
}

function requireSubjectAccess(req, res, subject) {
  if (canAccessSubject(req.user, subject)) return true;
  res.status(403).json({ error: "You are not assigned to this subject" });
  return false;
}

module.exports = { canAccessClass, canAccessSubject, requireClassAccess, requireSubjectAccess };
