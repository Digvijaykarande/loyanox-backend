import crypto from "node:crypto";
import { ApiError } from "../../utils/ApiError.js";
import { ROLES, ROLE_RANK, USER_STATUS } from "../../config/constants.js";
import { escapeRegex, skipOf } from "../../utils/pagination.js";
import { idOf } from "../../utils/serialize.js";
import { sendAccountCredentialsEmail } from "../../utils/mailer.js";
import { nextCode } from "../common/counter.model.js";
import { scopeFilter } from "../common/scope.js";
import { hashPassword } from "../auth/password.js";
import { generateLoginEmail, loginDomainFor, slugifyName } from "./loginEmail.js";
import { RefreshToken } from "../auth/refreshToken.model.js";
import { Task } from "../tasks/task.model.js";
import { taskProgress } from "../tasks/taskSteps.js";
import { Feedback } from "../feedback/feedback.model.js";
import { logActivity } from "../admin/activity.service.js";
import { notify } from "../notifications/notification.service.js";
import { User } from "./user.model.js";
import { serializeMentorOption, serializeUser } from "./user.serializer.js";

const POPULATE = [{ path: "mentor", select: "name code email role avatar" }];

async function codeFor(role) {
  if (role === ROLES.SUPER_ADMIN) return nextCode("user-super-admin", "SADM", { start: 0, pad: 3 });
  if (role === ROLES.ADMIN) return nextCode("user-admin", "ADM", { start: 0, pad: 3 });
  if (role === ROLES.PROJECT_MANAGER) return nextCode("user-pm", "PM", { start: 0, pad: 3 });
  if (role === ROLES.MENTOR) return nextCode("user-mentor", "MTR", { start: 0, pad: 3 });
  const year = new Date().getFullYear();
  return nextCode(`user-intern-${year}`, `LYX-INT-${year}`, { start: 0, pad: 3 });
}

/** Progress per intern, intern counts and ratings per mentor/PM, in three queries for the whole page. */
async function statsFor(users) {
  const internIds = users.filter((u) => u.role === ROLES.INTERN).map((u) => u._id);
  const mentorIds = users
    .filter((u) => u.role === ROLES.MENTOR || u.role === ROLES.PROJECT_MANAGER)
    .map((u) => u._id);
  const [tasks, assigned, ratings] = await Promise.all([
    internIds.length
      ? Task.find({ assignees: { $in: internIds } })
          .select("assignees steps")
          .lean()
      : [],
    mentorIds.length
      ? User.find({ role: ROLES.INTERN, mentor: { $in: mentorIds }, isActive: true })
          .select("mentor")
          .lean()
      : [],
    mentorIds.length
      ? Feedback.find({ mentor: { $in: mentorIds }, rating: { $gt: 0 } })
          .select("mentor rating")
          .lean()
      : [],
  ]);

  const stats = new Map();
  for (const id of internIds) {
    const mine = tasks.filter((t) => t.assignees.some((a) => idOf(a) === idOf(id)));
    const progress = mine.length
      ? Math.round(mine.reduce((sum, t) => sum + taskProgress(t.steps).percent, 0) / mine.length)
      : 0;
    stats.set(idOf(id), { progress });
  }
  for (const id of mentorIds) {
    const rated = ratings.filter((r) => idOf(r.mentor) === idOf(id));
    stats.set(idOf(id), {
      internCount: assigned.filter((a) => idOf(a.mentor) === idOf(id)).length,
      rating: rated.length
        ? Math.round((rated.reduce((s, r) => s + r.rating, 0) / rated.length) * 10) / 10
        : null,
    });
  }
  return stats;
}

const withStats = async (users) => {
  const stats = await statsFor(users);
  return users.map((u) => serializeUser(u, stats.get(idOf(u))));
};

/* -------------------------------- queries ----------------------------- */

export async function list(user, query) {
  const filter = { ...(await scopeFilter(user, "users")) };
  if (query.role) filter.role = query.role;
  if (query.status) filter.status = query.status;
  if (query.search) {
    const rx = { $regex: escapeRegex(query.search), $options: "i" };
    filter.$and = [{ $or: [{ name: rx }, { email: rx }, { team: rx }] }];
  }
  const [items, total] = await Promise.all([
    User.find(filter)
      .sort({ createdAt: 1 })
      .skip(skipOf(query))
      .limit(query.limit)
      .populate(POPULATE)
      .lean(),
    User.countDocuments(filter),
  ]);
  return { items: await withStats(items), total };
}

/** Any signed-in user: approved, active mentors & project managers (used by the intern's feedback request form). */
export async function mentorOptions() {
  const mentors = await User.find({
    role: { $in: [ROLES.MENTOR, ROLES.PROJECT_MANAGER] },
    isActive: true,
    isApproved: true,
  })
    .sort({ name: 1 })
    .lean();
  return mentors.map(serializeMentorOption);
}

/* ------------------------------- mutations ---------------------------- */

async function resolveMentor(mentorId) {
  if (!mentorId) return undefined;
  const mentor = await User.findOne({
    _id: mentorId,
    role: { $in: [ROLES.MENTOR, ROLES.PROJECT_MANAGER] },
    isActive: true,
  });
  if (!mentor) throw ApiError.unprocessable("Mentor not found", { code: "INVALID_MENTOR" });
  return mentor._id;
}

const DASHBOARD_BY_ROLE = {
  [ROLES.SUPER_ADMIN]: "/admin",
  [ROLES.ADMIN]: "/admin",
  [ROLES.PROJECT_MANAGER]: "/pm",
  [ROLES.MENTOR]: "/mentor",
  [ROLES.INTERN]: "/dashboard",
};

const CREATE_PERM_BY_ROLE = {
  [ROLES.ADMIN]: "canCreateAdmins",
  [ROLES.PROJECT_MANAGER]: "canCreateProjectManagers",
  [ROLES.MENTOR]: "canCreateMentors",
  [ROLES.INTERN]: "canCreateInterns",
};

function assertCanCreateRole(actor, targetRole) {
  if (actor.role === ROLES.SUPER_ADMIN) return;
  const perm = CREATE_PERM_BY_ROLE[targetRole];
  if (!perm || !actor.permissions?.[perm]) {
    throw ApiError.forbidden("You do not have permission to create this account type", {
      code: "INSUFFICIENT_PERMISSIONS",
    });
  }
}

/** Nobody but the Super Admin can hand out a create-permission they don't hold themselves. */
export function assertCanGrant(actor, requested, current = {}) {
  if (actor.role === ROLES.SUPER_ADMIN || !requested) return;
  const excess = Object.values(CREATE_PERM_BY_ROLE).some(
    (perm) => requested[perm] && !current[perm] && !actor.permissions?.[perm],
  );
  if (excess) {
    throw ApiError.forbidden("You cannot grant a permission you don't have", {
      code: "INSUFFICIENT_PERMISSIONS",
    });
  }
}

/** Role and permission changes: never your own, and never beyond what you may create. */
export function assertCanChangeAccess(actor, user, input) {
  if (actor.role === ROLES.SUPER_ADMIN) return;
  const roleChanges = input.role !== undefined && input.role !== user.role;
  const permsChange = Object.entries(input.permissions ?? {}).some(
    ([key, value]) => value !== undefined && Boolean(value) !== Boolean(user.permissions?.[key]),
  );
  if (idOf(user) === idOf(actor) && (roleChanges || permsChange)) {
    throw ApiError.forbidden("You cannot change your own role or permissions", {
      code: "SELF_ACCESS_CHANGE",
    });
  }
  if (roleChanges) assertCanCreateRole(actor, input.role);
  assertCanGrant(actor, input.permissions, user.permissions ?? {});
}

/** Shows the company login address a new account would get, and flags if the base name email already exists. */
export async function previewLoginEmail(admin, { name, role }) {
  assertCanCreateRole(admin, role);
  const domain = loginDomainFor(role);
  const base = slugifyName(name);
  const baseEmail = base && domain ? `${base}@${domain}` : null;
  const email = await generateLoginEmail(name, role);
  const duplicate = Boolean(baseEmail && email !== baseEmail);
  return { email, baseEmail, domain, duplicate };
}

const isDuplicateKey = (err) => err?.code === 11000;

export async function create(admin, input) {
  assertCanCreateRole(admin, input.role);
  assertCanGrant(admin, input.permissions);
  if (await User.exists({ personalEmail: input.personalEmail })) {
    throw ApiError.conflict("An account already exists for this personal email", {
      code: "PERSONAL_EMAIL_TAKEN",
    });
  }
  const roleDomain = loginDomainFor(input.role);
  let customLoginEmail = null;
  if (input.loginEmail) {
    const normalized = input.loginEmail.trim().toLowerCase();
    const [, dom] = normalized.split("@");
    if (dom !== roleDomain) {
      throw ApiError.unprocessable(`Sign-in email must end with @${roleDomain}`, {
        code: "INVALID_LOGIN_EMAIL_DOMAIN",
      });
    }
    if (await User.exists({ email: normalized })) {
      throw ApiError.conflict("This sign-in email is already taken. Please choose another.", {
        code: "LOGIN_EMAIL_TAKEN",
      });
    }
    customLoginEmail = normalized;
  }

  const [fallbackFirst, ...fallbackRest] = input.name.split(/\s+/);
  const firstName = input.firstName?.trim() || fallbackFirst;
  const lastName = input.lastName !== undefined ? input.lastName.trim() : fallbackRest.join(" ");
  const isMentorLike = input.role === ROLES.MENTOR || input.role === ROLES.PROJECT_MANAGER;
  const canHavePerms = [ROLES.ADMIN, ROLES.PROJECT_MANAGER, ROLES.MENTOR].includes(input.role);
  const permissions = canHavePerms
    ? {
        canCreateAdmins: Boolean(input.permissions?.canCreateAdmins),
        canCreateProjectManagers: Boolean(input.permissions?.canCreateProjectManagers),
        canCreateMentors: Boolean(input.permissions?.canCreateMentors),
        canCreateInterns: Boolean(input.permissions?.canCreateInterns),
      }
    : undefined;

  const passwordHash = await hashPassword(input.password);
  const code = await codeFor(input.role);
  const build = async () =>
    User.create({
      name: input.name,
      email: customLoginEmail || (await generateLoginEmail(input.name, input.role)),
      personalEmail: input.personalEmail,
      passwordHash,
      mustChangePassword: true,
      role: input.role,
      code,
      status: isMentorLike ? USER_STATUS.AVAILABLE : USER_STATUS.ACTIVE,
      isApproved: true, // created by an admin, so no approval step
      team: input.team,
      cohort: input.cohort,
      mentor: input.role === ROLES.INTERN ? await resolveMentor(input.mentorId) : undefined,
      specialty: input.specialty,
      capacity: input.capacity,
      skills: input.skills ?? [],
      ...(permissions && { permissions }),
      profile: { firstName, lastName },
    });
  let created;
  try {
    created = await build();
  } catch (err) {
    // Two accounts with the same name created at the same moment: pick the next free address once.
    if (!isDuplicateKey(err) || !String(err.message).includes("email")) throw err;
    created = await build();
  }
  await logActivity({
    type: "user-created",
    title: `${created.name} added`,
    detail: created.role,
    actor: admin,
  });

  const emailDelivery =
    input.sendEmail !== false
      ? await sendAccountCredentialsEmail({
          to: created.personalEmail,
          loginEmail: created.email,
          name: created.name,
          role: created.role,
          temporaryPassword: input.password,
          skills: created.skills,
          permissions: created.permissions,
        })
      : { sent: false, reason: "SKIPPED_BY_ADMIN" };

  const serialized = (
    await withStats([await User.findById(created._id).populate(POPULATE).lean()])
  )[0];
  return { ...serialized, emailDelivery };
}

/** Loads an account the actor is allowed to manage: it must be ranked below them. */
async function loadManageable(actor, id) {
  const user = await User.findById(id);
  // A hidden account looks the same as a missing one.
  if (!user || (user.role === ROLES.SUPER_ADMIN && actor.role !== ROLES.SUPER_ADMIN)) {
    throw ApiError.notFound("User not found");
  }
  if (idOf(user) !== idOf(actor) && ROLE_RANK[actor.role] <= ROLE_RANK[user.role]) {
    throw ApiError.forbidden("You can only manage accounts below your own role", { code: "ROLE_TOO_LOW" });
  }
  return user;
}

export async function update(admin, id, input) {
  const user = await loadManageable(admin, id);
  assertCanChangeAccess(admin, user, input);
  if (input.role !== undefined && input.role !== user.role && ROLE_RANK[input.role] >= ROLE_RANK[admin.role]) {
    throw ApiError.forbidden("You cannot give an account a role equal to or above your own", { code: "ROLE_TOO_HIGH" });
  }
  if (idOf(user) === idOf(admin) && (input.isActive === false || input.isApproved === false)) {
    throw ApiError.conflict("You cannot disable your own account", { code: "SELF_DISABLE" });
  }

  for (const key of [
    "name",
    "role",
    "team",
    "cohort",
    "specialty",
    "capacity",
    "skills",
    "status",
    "isApproved",
    "isActive",
  ]) {
    if (input[key] !== undefined) user[key] = input[key];
  }
  if (input.permissions !== undefined) {
    user.permissions = {
      canCreateAdmins: Boolean(
        input.permissions.canCreateAdmins ?? user.permissions?.canCreateAdmins,
      ),
      canCreateProjectManagers: Boolean(
        input.permissions.canCreateProjectManagers ?? user.permissions?.canCreateProjectManagers,
      ),
      canCreateMentors: Boolean(
        input.permissions.canCreateMentors ?? user.permissions?.canCreateMentors,
      ),
      canCreateInterns: Boolean(
        input.permissions.canCreateInterns ?? user.permissions?.canCreateInterns,
      ),
    };
  }
  if (input.name !== undefined) {
    const [firstName, ...rest] = input.name.split(/\s+/);
    user.profile.firstName = firstName;
    user.profile.lastName = rest.join(" ");
  }
  if (input.mentorId !== undefined && user.role === ROLES.INTERN) {
    user.mentor = await resolveMentor(input.mentorId);
  }
  await user.save();
  if (input.isActive === false) await revokeSessions(user._id);
  return (await withStats([await User.findById(id).populate(POPULATE).lean()]))[0];
}

function generateTemporaryPassword(length = 12) {
  const pools = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%&*"];
  const all = pools.join("");
  const chars = pools.map((pool) => pool[crypto.randomInt(pool.length)]);
  while (chars.length < length) chars.push(all[crypto.randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export async function approve(admin, id) {
  const user = await loadManageable(admin, id);
  const wasUnapprovedIntern = user.role === ROLES.INTERN && !user.isApproved;
  let temporaryPassword = null;
  let emailDelivery = null;

  if (wasUnapprovedIntern) {
    temporaryPassword = generateTemporaryPassword();
    user.passwordHash = await hashPassword(temporaryPassword);
    user.mustChangePassword = true;
    user.isActive = true;
  }

  user.isApproved = true;
  await user.save();

  if (wasUnapprovedIntern && user.personalEmail) {
    emailDelivery = await sendAccountCredentialsEmail({
      to: user.personalEmail,
      loginEmail: user.email,
      name: user.name,
      role: user.role,
      temporaryPassword,
      skills: user.skills,
      permissions: user.permissions,
    });
  }

  await notify(user._id, {
    type: "account-approved",
    title: user.role === ROLES.INTERN ? "Your intern account is approved" : "Your mentor account is approved",
    description:
      user.role === ROLES.INTERN
        ? "Sign in with your Loyanox email and temporary password to get started."
        : "You can now review work and give feedback.",
    category: "Account",
    accent: "emerald",
    actionLabel: "Open dashboard",
    link: DASHBOARD_BY_ROLE[user.role] ?? "/dashboard",
  });
  await logActivity({
    type: user.role === ROLES.INTERN ? "intern-approved" : "mentor-approved",
    title: `${user.name} approved`,
    actor: admin,
  });

  const serialized = (await withStats([await User.findById(id).populate(POPULATE).lean()]))[0];
  return {
    ...serialized,
    ...(temporaryPassword && { temporaryPassword }),
    ...(emailDelivery && { emailDelivery }),
  };
}

const revokeSessions = (userId) =>
  RefreshToken.updateMany(
    { user: userId, revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date() } },
  );

/** Accounts are deactivated, never deleted, so tasks, submissions and feedback keep their history. */
export async function deactivate(admin, id) {
  return update(admin, id, { isActive: false, status: USER_STATUS.INACTIVE });
}

/** There is no email service yet, so admins can set a new password for someone who forgot theirs. */
export async function resetPassword(admin, id, { newPassword }) {
  await loadManageable(admin, id);
  const user = await User.findById(id).select("+passwordHash");
  user.passwordHash = await hashPassword(newPassword);
  user.mustChangePassword = true; // a password an admin chose is temporary, like a new account's
  user.passwordChangedAt = new Date();
  user.failedLoginAttempts = 0;
  user.lockUntil = undefined;
  await user.save();
  await revokeSessions(user._id);
  await logActivity({
    type: "password-reset",
    title: `Password reset for ${user.name}`,
    actor: admin,
  });
}
