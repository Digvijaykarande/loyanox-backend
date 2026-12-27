import test from "node:test";
import assert from "node:assert/strict";
import { accountStateOf } from "../src/modules/users/user.serializer.js";

const base = { isActive: true, isApproved: true, role: "intern", mustChangePassword: false };

test("a new account that has never signed in is pending", () => {
  assert.equal(accountStateOf({ ...base, mustChangePassword: true }), "pending");
});

test("signing in with the temporary password makes it inactive until the password is changed", () => {
  assert.equal(accountStateOf({ ...base, mustChangePassword: true, lastLoginAt: new Date() }), "inactive");
});

test("changing the temporary password makes it active", () => {
  assert.equal(accountStateOf({ ...base, lastLoginAt: new Date() }), "active");
});

test("deactivated and unapproved accounts are reported first", () => {
  assert.equal(accountStateOf({ ...base, isActive: false, mustChangePassword: true }), "deactivated");
  assert.equal(accountStateOf({ ...base, role: "mentor", isApproved: false }), "pending_approval");
});
