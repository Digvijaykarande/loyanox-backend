export const ROLES = Object.freeze({
  INTERN: "intern",
  MENTOR: "mentor",
  PROJECT_MANAGER: "project_manager",
  ADMIN: "admin",
  SUPER_ADMIN: "super_admin",
});
export const ROLE_VALUES = Object.values(ROLES);

/**
 * Every account signs in with a company address, never with a personal one. The part before the @
 * comes from the person's name; the domain depends on the role. The personal email is only used to
 * deliver the first credentials.
 */
export const LOGIN_EMAIL_DOMAINS = Object.freeze({
  [ROLES.INTERN]: "inter-loyanox.com",
  [ROLES.MENTOR]: "mentor-loyanox.com",
  [ROLES.PROJECT_MANAGER]: "admin-loyanox.com",
  [ROLES.ADMIN]: "admin-loyanox.com",
  [ROLES.SUPER_ADMIN]: "super-loyanox.com",
});
export const LOGIN_EMAIL_DOMAIN_VALUES = Object.freeze([...new Set(Object.values(LOGIN_EMAIL_DOMAINS))]);

export const API_PREFIX = "/api";

const values = (obj) => Object.freeze(Object.values(obj));

export const USER_STATUS = Object.freeze({
  ACTIVE: "Active",
  AT_RISK: "At risk",
  COMPLETED: "Completed",
  AVAILABLE: "Available",
  ON_LEAVE: "On leave",
  INACTIVE: "Inactive",
});
export const USER_STATUS_VALUES = values(USER_STATUS);

export const PROJECT_STATUS = Object.freeze({
  PLANNING: "Planning",
  IN_PROGRESS: "In Progress",
  UNDER_REVIEW: "Under Review",
  COMPLETED: "Completed",
});
export const PROJECT_STATUS_VALUES = values(PROJECT_STATUS);

export const PRIORITY = Object.freeze({ HIGH: "High", MEDIUM: "Medium", LOW: "Low" });
export const PRIORITY_VALUES = values(PRIORITY);

export const PROJECT_TYPE = Object.freeze({
  BEGINNER: "Beginner",
  INTERMEDIATE: "Intermediate",
  ADVANCE: "Advance",
});
export const PROJECT_TYPE_VALUES = values(PROJECT_TYPE);

export const TASK_STATUS = Object.freeze({
  TODO: "To do",
  IN_PROGRESS: "In progress",
  DONE: "Done",
});
export const TASK_STATUS_VALUES = values(TASK_STATUS);

export const SUBMISSION_TYPE = Object.freeze({
  SOURCE_CODE: "Source Code",
  DOCUMENTATION: "Documentation",
  DESIGN: "Design Artifacts",
  QA: "QA & Testing",
});
export const SUBMISSION_TYPE_VALUES = values(SUBMISSION_TYPE);

export const SUBMISSION_STATUS = Object.freeze({
  PENDING: "Pending",
  APPROVED: "Approved",
  CHANGES_REQUESTED: "Changes Requested",
  WITHDRAWN: "Withdrawn",
});
export const SUBMISSION_STATUS_VALUES = values(SUBMISSION_STATUS);

export const FEEDBACK_STATUS = Object.freeze({
  ACTION_REQUIRED: "Action Required",
  IN_REVIEW: "In Review",
  RESOLVED: "Resolved",
});
export const FEEDBACK_STATUS_VALUES = values(FEEDBACK_STATUS);
export const FEEDBACK_CATEGORIES = [
  "Code Quality",
  "System Design",
  "Testing",
  "UI / UX",
  "Security",
];

export const ROADMAP_STATUS_VALUES = Object.freeze(["done", "current", "upcoming"]);
export const NOTIFICATION_ACCENTS = Object.freeze([
  "emerald",
  "blue",
  "violet",
  "amber",
  "rose",
  "sky",
]);

/** Higher rank = more authority. An account may only be managed by someone ranked above it. */
export const ROLE_RANK = Object.freeze({
  [ROLES.SUPER_ADMIN]: 4,
  [ROLES.ADMIN]: 3,
  [ROLES.PROJECT_MANAGER]: 2,
  [ROLES.MENTOR]: 1,
  [ROLES.INTERN]: 0,
});
