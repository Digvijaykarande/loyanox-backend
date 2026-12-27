import nodemailer from "nodemailer";
import { env } from "../config/env.js";
import { logger } from "./logger.js";

const ROLE_LABELS = {
  super_admin: "Super Admin",
  admin: "Admin",
  project_manager: "Project Manager",
  mentor: "Mentor",
  intern: "Intern",
};

const PERMISSION_LABELS = {
  canCreateAdmins: "Create Admins",
  canCreateProjectManagers: "Create Project Managers",
  canCreateMentors: "Create Mentors",
  canCreateInterns: "Create Interns",
};

let transporter = null;

export function isMailerConfigured() {
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
}

function getTransporter() {
  if (!isMailerConfigured()) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
  }
  return transporter;
}

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Sends a welcome email with the user's login email, temporary password, and a sign-in button.
 * Never throws when SMTP is unconfigured; returns `{ sent, reason? }` so the UI can inform the admin.
 */
export async function sendAccountCredentialsEmail({
  to,
  loginEmail,
  name,
  role,
  temporaryPassword,
  skills = [],
  permissions = {},
}) {
  const client = getTransporter();
  if (!client) {
    logger.warn({ to, role }, "SMTP not configured — skipping credentials email");
    return { sent: false, reason: "SMTP_NOT_CONFIGURED" };
  }

  const baseUrl = (env.APP_URL || env.CLIENT_URLS[0] || "http://localhost:3000").replace(/\/+$/, "");
  const loginUrl = `${baseUrl}/auth/login`;
  const roleLabel = ROLE_LABELS[role] || role;
  const granted = Object.entries(permissions || {})
    .filter(([, allowed]) => Boolean(allowed))
    .map(([key]) => PERMISSION_LABELS[key])
    .filter(Boolean);

  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(loginEmail || to);
  const safePassword = escapeHtml(temporaryPassword);
  const safeRole = escapeHtml(roleLabel);

  const skillsHtml =
    skills.length > 0
      ? `<tr>
          <td style="padding:8px 0;color:#64748b;font-size:13px;vertical-align:top;">Tech Stack / Skills</td>
          <td style="padding:8px 0;color:#0f172a;font-size:13px;font-weight:600;text-align:right;">${escapeHtml(skills.join(", "))}</td>
        </tr>`
      : "";

  const permsHtml =
    granted.length > 0
      ? `<tr>
          <td style="padding:8px 0;color:#64748b;font-size:13px;vertical-align:top;">Permissions</td>
          <td style="padding:8px 0;color:#0f172a;font-size:13px;font-weight:600;text-align:right;">${escapeHtml(granted.join(", "))}</td>
        </tr>`
      : "";

  const html = `
  <!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title>Your Loyanox Account Credentials</title>
    </head>
    <body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;padding:32px 16px;">
        <tr>
          <td align="center">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden;box-shadow:0 4px 20px rgba(15,23,42,0.06);">
              <tr>
                <td style="background:linear-gradient(135deg,#4f46e5,#7c3aed);padding:28px 32px;color:#ffffff;">
                  <p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;opacity:0.85;">Loyanox Platform</p>
                  <h1 style="margin:0;font-size:22px;font-weight:700;line-height:1.3;">Welcome to Loyanox, ${safeName}</h1>
                  <p style="margin:8px 0 0;font-size:14px;opacity:0.9;">Your <strong>${safeRole}</strong> account has been created.</p>
                </td>
              </tr>
              <tr>
                <td style="padding:28px 32px;">
                  <p style="margin:0 0 18px;color:#334155;font-size:14px;line-height:1.6;">
                    This email only delivers your first credentials. Sign in with your Loyanox login email shown below, not with this personal address. For your security, please update your temporary password from Settings after your first login.
                  </p>
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px 20px;margin-bottom:24px;">
                    <tr>
                      <td style="padding:8px 0;color:#64748b;font-size:13px;">Role</td>
                      <td style="padding:8px 0;color:#0f172a;font-size:13px;font-weight:600;text-align:right;">${safeRole}</td>
                    </tr>
                    <tr>
                      <td style="padding:8px 0;color:#64748b;font-size:13px;border-top:1px solid #e2e8f0;">Login email</td>
                      <td style="padding:8px 0;color:#0f172a;font-size:13px;font-weight:600;text-align:right;border-top:1px solid #e2e8f0;">${safeEmail}</td>
                    </tr>
                    <tr>
                      <td style="padding:8px 0;color:#64748b;font-size:13px;border-top:1px solid #e2e8f0;">Temporary Password</td>
                      <td style="padding:8px 0;color:#4f46e5;font-size:14px;font-weight:700;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;text-align:right;border-top:1px solid #e2e8f0;">${safePassword}</td>
                    </tr>
                    ${skillsHtml}
                    ${permsHtml}
                  </table>
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                    <tr>
                      <td align="center">
                        <a href="${loginUrl}" style="display:inline-block;background-color:#4f46e5;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 28px;border-radius:10px;">
                          Sign in to Loyanox
                        </a>
                      </td>
                    </tr>
                  </table>
                  <p style="margin:22px 0 0;color:#94a3b8;font-size:12px;line-height:1.5;text-align:center;">
                    If the button doesn't work, copy and paste this link into your browser:<br />
                    <a href="${loginUrl}" style="color:#4f46e5;word-break:break-all;">${loginUrl}</a>
                  </p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
  </html>`;

  const text = [
    `Welcome to Loyanox, ${name}!`,
    `Your ${roleLabel} account has been created.`,
    ``,
    `Login email: ${loginEmail || to}`,
    `Temporary Password: ${temporaryPassword}`,
    skills.length ? `Tech Stack / Skills: ${skills.join(", ")}` : null,
    granted.length ? `Permissions: ${granted.join(", ")}` : null,
    ``,
    `Sign in here: ${loginUrl}`,
    `Sign in with the Loyanox login email above, not your personal address.`,
    `Please change your temporary password after signing in.`,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const info = await client.sendMail({
      from: env.SMTP_FROM || `"Loyanox Platform" <${env.SMTP_USER}>`,
      to,
      subject: `Your Loyanox ${roleLabel} Account Credentials`,
      text,
      html,
    });
    logger.info({ to, role, messageId: info.messageId }, "Account credentials email sent");
    return { sent: true, messageId: info.messageId };
  } catch (err) {
    logger.error({ err, to, role }, "Failed to send account credentials email");
    return { sent: false, reason: err.message || "SMTP_SEND_FAILED" };
  }
}
