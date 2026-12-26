/**
 * Attendance service. The implementation is split by concern under
 * `./attendance/`; this file keeps the original import path stable.
 */
export {
  workDayFor,
  loadStudentState,
  autoCloseExpiredSessions,
} from "./attendance/common";
export {
  loadPublicRows,
  getPublicPayload,
  refreshPublicRowForToday,
} from "./attendance/public-board";
export {
  punchStudent,
  getTodayForStudent,
  type PunchResult,
  type PunchOptions,
} from "./attendance/punch";
export {
  adminCreateAttendance,
  adminUpdateAttendance,
  adminDeleteAttendance,
} from "./attendance/admin-edit";
export {
  listPendingPunches,
  getPendingPunchCount,
  approvePunch,
  rejectPunch,
} from "./attendance/approvals";
export {
  getAdminAttendance,
  getAdminAttendanceForStudent,
  countStudentAttendance,
  getStudentHistory,
  getStudentAverageAttendanceMinutes,
  getDashboardStats,
  getDailyEntrantTrend,
} from "./attendance/queries";
