import { LOGIN_EMAIL_DOMAINS } from "../../config/constants.js";
import { ApiError } from "../../utils/ApiError.js";
import { escapeRegex } from "../../utils/pagination.js";
import { User } from "./user.model.js";

const MAX_LOCAL_PART = 40;

/** "Digvijay Karande" -> "digvijaykarande". Accents are dropped; anything that is not a-z / 0-9 is removed. */
export const slugifyName = (name = "") =>
  String(name)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, MAX_LOCAL_PART);

export const loginDomainFor = (role) => LOGIN_EMAIL_DOMAINS[role];

/** Picks `base@domain`, or `base2@domain`, `base3@domain`... when the address is already taken. */
export function pickFreeLocalPart(base, takenLocalParts) {
  if (!takenLocalParts.has(base)) return base;
  let n = 2;
  while (takenLocalParts.has(`${base}${n}`)) n += 1;
  return `${base}${n}`;
}

/** Builds the company login address for a new account, e.g. rohan@mentor-loyanox.com. */
export async function generateLoginEmail(name, role) {
  const domain = loginDomainFor(role);
  if (!domain) throw ApiError.unprocessable("This role cannot be given a login email", { code: "INVALID_ROLE" });

  const base = slugifyName(name);
  if (!base) {
    throw ApiError.unprocessable("Enter the name using English letters so a login email can be created", {
      code: "INVALID_NAME_FOR_EMAIL",
    });
  }

  const rx = new RegExp(`^${escapeRegex(base)}\\d*@${escapeRegex(domain)}$`);
  const existing = await User.find({ email: rx }).select("email").lean();
  const taken = new Set(existing.map((u) => u.email.split("@")[0]));
  return `${pickFreeLocalPart(base, taken)}@${domain}`;
}
