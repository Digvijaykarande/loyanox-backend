import { z } from "zod";
import { emailField, passwordField } from "../users/user.schema.js";

export const loginBody = z.object({
  email: emailField,
  password: z.string().min(1, "Enter your password").max(200),
  remember: z.boolean().default(true),
});

export const registerInternBody = z.object({
  name: z.string().trim().min(2, "Enter your full name").max(120),
  personalEmail: emailField,
  cohort: z.string().trim().max(60).optional(),
  phone: z.string().trim().max(30).optional(),
});

export const changePasswordBody = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: passwordField,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    message: "New password must be different from the current one",
    path: ["newPassword"],
  });
