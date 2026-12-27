import { ROLES } from "../../config/constants.js";

/**
 * Notifications are stored with one link per notification, but the same notification can go to
 * recipients of different roles (for example every reviewer of a submission), and each role has its
 * own area in the app: /dashboard (intern), /mentor, /pm and /admin. A link into another role's area
 * is refused by that area's route guard, so the link is rewritten for the recipient when it is read.
 * This also repairs notifications that were stored before this existed.
 */

const BASE = {
  [ROLES.SUPER_ADMIN]: "/admin",
  [ROLES.ADMIN]: "/admin",
  [ROLES.PROJECT_MANAGER]: "/pm",
  [ROLES.MENTOR]: "/mentor",
  [ROLES.INTERN]: "/dashboard",
};

// The pages that exist under each area (mirrors frontend/src/app).
const PAGES = {
  "/dashboard": ["feedback", "my-projects", "notification", "profile", "progress", "settings", "storage", "submit-work"],
  "/mentor": ["feedback", "interns", "mentors", "projects", "settings", "storage", "submissions"],
  "/pm": ["feedback", "interns", "projects", "settings", "submissions"],
  "/admin": ["assignments", "mentors", "payments", "profile", "projects", "storage", "submissions", "users"],
};

// The same screen is named differently for interns and for staff.
const INTERN_TO_STAFF = { "my-projects": "projects", "submit-work": "submissions" };
const STAFF_TO_INTERN = { projects: "my-projects", submissions: "submit-work" };

const areaOf = (path) => Object.keys(PAGES).find((base) => path === base || path.startsWith(`${base}/`));

/** Returns the link a recipient with this role can actually open ("" when there is no link). */
export function linkForRole(link, role) {
  if (typeof link !== "string" || !link.startsWith("/")) return "";
  const target = BASE[role];
  if (!target) return link;

  const [path, ...queryParts] = link.split("?");
  const query = queryParts.length ? `?${queryParts.join("?")}` : "";
  const from = areaOf(path);
  if (!from) return link; // not an in-app role area; leave it alone
  let section = path.slice(from.length).split("/").filter(Boolean)[0];
  // Stored before the separate Tasks pages were removed: tasks now live with their projects.
  const retired = section === "tasks";
  if (retired) section = from === "/dashboard" ? "my-projects" : "projects";
  if (from === target && !retired) return link;

  if (!section) return target;

  let mapped = section;
  if (from === "/dashboard") mapped = INTERN_TO_STAFF[section] ?? section;
  if (target === "/dashboard") mapped = STAFF_TO_INTERN[section] ?? section;

  return PAGES[target].includes(mapped) ? `${target}/${mapped}${query}` : target;
}
