import { z } from "zod";
import { LOGIN_EMAIL_DOMAIN_VALUES, ROLES, ROLE_VALUES, USER_STATUS_VALUES } from "../../config/constants.js";
import { objectId } from "../../utils/objectId.js";
import { paginationShape } from "../../utils/pagination.js";
import { text } from "../../utils/zodFields.js";
import { emailField, passwordField } from "./user.schema.js";

const permissionsShape = z.object({
  canCreateAdmins: z.boolean().optional(),
  canCreateProjectManagers: z.boolean().optional(),
  canCreateMentors: z.boolean().optional(),
  canCreateInterns: z.boolean().optional(),
});

export const listUsersQuery = z.object({
  ...paginationShape,
  role: z.enum(ROLE_VALUES).optional(),
  status: z.enum(USER_STATUS_VALUES).optional(),
  search: text(100).optional(),
});

const CREATABLE_ROLES = [ROLES.INTERN, ROLES.MENTOR, ROLES.PROJECT_MANAGER, ROLES.ADMIN];

// The personal address only receives the first credentials; it can never be a company login address.
const personalEmailField = emailField.refine(
  (value) => !LOGIN_EMAIL_DOMAIN_VALUES.includes(value.split("@")[1]),
  "Use the person's personal email, not a Loyanox address",
);

export const loginEmailPreviewQuery = z.object({
  name: text(120).min(1, "Enter the full name"),
  role: z.enum(CREATABLE_ROLES),
});

export const createUserBody = z.object({
  name: text(120).min(2, "Enter the full name"),
  firstName: text(60).optional(),
  lastName: text(60).optional(),
  personalEmail: personalEmailField,
  loginEmail: emailField.optional(),
  password: passwordField,
  role: z.enum(CREATABLE_ROLES),
  team: text(80).optional(),
  cohort: text(60).optional(),
  mentorId: objectId.nullable().optional(),
  specialty: text(120).optional(),
  capacity: z.number().int().min(0).max(100).optional(),
  skills: z.array(text(40).min(1)).max(25).optional(),
  permissions: permissionsShape.optional(),
  sendEmail: z.boolean().optional(),
});

export const updateUserBody = z.object({
  name: text(120).min(2).optional(),
  role: z.enum([ROLES.INTERN, ROLES.MENTOR, ROLES.PROJECT_MANAGER, ROLES.ADMIN]).optional(),
  team: text(80).optional(),
  cohort: text(60).optional(),
  mentorId: objectId.nullable().optional(),
  specialty: text(120).optional(),
  capacity: z.number().int().min(0).max(100).optional(),
  skills: z.array(text(40).min(1)).max(25).optional(),
  permissions: permissionsShape.optional(),
  status: z.enum(USER_STATUS_VALUES).optional(),
  isActive: z.boolean().optional(),
  isApproved: z.boolean().optional(),
});

export const resetPasswordBody = z.object({ newPassword: passwordField });
