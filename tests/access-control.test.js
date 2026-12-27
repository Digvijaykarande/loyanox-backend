import test from "node:test";
import assert from "node:assert/strict";
import { assertCanChangeAccess, assertCanGrant } from "../src/modules/users/user.admin.service.js";

const admin = { _id: "a1", role: "admin", permissions: { canCreateInterns: true } };
const intern = { _id: "i1", role: "intern", permissions: {} };

test("an admin cannot raise their own permissions", () => {
  assert.throws(() => assertCanChangeAccess(admin, admin, { permissions: { canCreateAdmins: true } }));
});

test("re-sending unchanged role and permissions is allowed", () => {
  const input = { role: "admin", permissions: { canCreateInterns: true } };
  assert.doesNotThrow(() => assertCanChangeAccess(admin, admin, input));
});

test("nobody can grant a permission they lack, or promote without the create right", () => {
  assert.throws(() => assertCanGrant(admin, { canCreateMentors: true }));
  assert.throws(() => assertCanChangeAccess(admin, intern, { role: "mentor" }));
});

test("the super admin is not restricted", () => {
  const boss = { _id: "s1", role: "super_admin" };
  assert.doesNotThrow(() => assertCanChangeAccess(boss, intern, { role: "mentor" }));
});
