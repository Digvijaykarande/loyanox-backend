import { idOf, iso, personOf } from "../../utils/serialize.js";

/**
 * One word for where an account is in its life, shown as a coloured badge:
 *   deactivated       switched off by an admin
 *   pending_approval  a mentor / project manager waiting for approval
 *   pending           created and emailed, the person has not signed in yet
 *   inactive          signed in with the temporary password but has not set their own yet
 *   active            password changed, fully set up
 */
export const accountStateOf = (u) => {
  if (!u.isActive) return "deactivated";
  if (!u.isApproved) return "pending_approval";
  if (u.mustChangePassword) return u.lastLoginAt ? "inactive" : "pending";
  return "active";
};

/** Full record for staff screens. `stats` is computed across collections by the service. */
export const serializeUser = (u, stats = {}) => ({
  id: idOf(u),
  code: u.code,
  name: u.name,
  email: u.email,
  personalEmail: u.personalEmail ?? "",
  role: u.role,
  status: u.status,
  accountState: accountStateOf(u),
  isApproved: Boolean(u.isApproved),
  isActive: Boolean(u.isActive),
  team: u.team ?? "",
  cohort: u.cohort ?? "",
  mentor: u.mentor?._id ? personOf(u.mentor) : u.mentor ? { id: idOf(u.mentor) } : null,
  specialty: u.specialty ?? "",
  capacity: u.capacity ?? 0,
  skills: Array.isArray(u.skills) ? u.skills : [],
  permissions: {
    canCreateAdmins: Boolean(u.permissions?.canCreateAdmins),
    canCreateProjectManagers: Boolean(u.permissions?.canCreateProjectManagers),
    canCreateMentors: Boolean(u.permissions?.canCreateMentors),
    canCreateInterns: Boolean(u.permissions?.canCreateInterns),
  },
  mustChangePassword: Boolean(u.mustChangePassword),
  avatarUrl: u.avatar?.url ?? null,
  joinedAt: iso(u.joinedAt ?? u.createdAt),
  lastLoginAt: iso(u.lastLoginAt),
  progress: stats.progress ?? 0,
  internCount: stats.internCount ?? 0,
  rating: stats.rating ?? null,
});

/** What an intern may know about a mentor (for the "request feedback" picker). */
export const serializeMentorOption = (u) => ({
  id: idOf(u),
  name: u.name,
  specialty: u.specialty ?? "",
  label: u.specialty ? `${u.name} — ${u.specialty}` : u.name,
});
