/**
 * Who may see what.
 *   admin   everything
 *   mentor  their own interns + whatever they created/mentor themselves
 *   intern  only their own records
 * Every list/read query goes through one of these so the rule lives in one place.
 */
import { ROLES } from "../../config/constants.js";
import { User } from "../users/user.model.js";
import { Task } from "../tasks/task.model.js";
import { Project } from "../projects/project.model.js";
import { scopeIdsCache } from "../../utils/caches.js";

/** Intern ids a mentor is responsible for (assigned directly, or via their tasks/projects). */
export function mentorInternIds(mentorId) {
  // One lookup per mentor at a time: a dashboard load asks for this a dozen times in parallel.
  return scopeIdsCache.wrap(String(mentorId), () => loadMentorInternIds(mentorId));
}

async function loadMentorInternIds(mentorId) {
  const [direct, viaTasks, viaProjects] = await Promise.all([
    User.find({ role: ROLES.INTERN, mentor: mentorId }).distinct("_id"),
    Task.find({ createdBy: mentorId }).distinct("assignees"),
    Project.find({ $or: [{ mentor: mentorId }, { projectManager: mentorId }, { createdBy: mentorId }] }).distinct("assignees"),
  ]);
  const unique = new Map();
  [...direct, ...viaTasks, ...viaProjects].forEach((id) => unique.set(String(id), id));
  return [...unique.values()];
}


/** Ids of the projects a mentor is the mentor or project manager of. */
const mentorProjectIds = (userId) =>
  scopeIdsCache.wrap(`projects:${userId}`, () =>
    Project.find({ $or: [{ mentor: userId }, { projectManager: userId }] }).distinct("_id"),
  );

/** Mongo filters restricting each collection to what `user` may see. `{}` means no restriction. */
export async function scopeFilter(user, kind) {
  if (user.role === ROLES.SUPER_ADMIN) return {};
  // An Admin sees everything except Super Admin accounts.
  if (user.role === ROLES.ADMIN) return kind === "users" ? { role: { $ne: ROLES.SUPER_ADMIN } } : {};
  if (user.role === ROLES.INTERN) {
    return {
      tasks: { assignees: user._id },
      projects: { assignees: user._id },
      submissions: { intern: user._id },
      feedback: { mentee: user._id },
      users: { _id: user._id },
    }[kind];
  }
  const [ids, projectIds] = await Promise.all([mentorInternIds(user._id), mentorProjectIds(user._id)]);
  const isPM = user.role === ROLES.PROJECT_MANAGER;
  return {
    tasks: {
      $or: [
        { createdBy: user._id },
        { assignees: { $in: ids } },
        { project: isPM ? { $ne: null } : { $in: projectIds } },
      ],
    },
    // Project managers have full access to all projects (view, create, edit, delete, assign).
    projects: isPM
      ? {}
      : { $or: [{ mentor: user._id }, { projectManager: user._id }, { createdBy: user._id }, { assignees: { $in: ids } }] },
    submissions: { intern: { $in: ids } },
    feedback: { $or: [{ mentor: user._id }, { mentee: { $in: ids } }] },
    // Project managers & mentors can assign work to any intern, so they need to see all interns, mentors, and PMs.
    users: { role: { $in: [ROLES.INTERN, ROLES.MENTOR, ROLES.PROJECT_MANAGER] } },
  }[kind];
}

/**
 * Who should be told that an intern did something that needs a review: the interns' mentors plus
 * anyone passed in `extra` (e.g. the task creator). Falls back to every admin so nothing is lost.
 */
export async function reviewerIdsFor(internIds, extra = []) {
  const mentors = await User.find({ _id: { $in: internIds } }).distinct("mentor");
  const wanted = [...mentors, ...extra].filter(Boolean);
  const staff = wanted.length
    ? await User.find({
        _id: { $in: wanted },
        role: { $in: [ROLES.MENTOR, ROLES.PROJECT_MANAGER, ROLES.ADMIN, ROLES.SUPER_ADMIN] },
        isActive: true,
      }).distinct("_id")
    : [];
  if (staff.length) return staff;
  return User.find({ role: { $in: [ROLES.SUPER_ADMIN, ROLES.ADMIN] }, isActive: true }).distinct("_id");
}
