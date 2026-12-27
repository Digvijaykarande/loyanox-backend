import test from "node:test";
import assert from "node:assert/strict";
import { loginDomainFor, pickFreeLocalPart, slugifyName } from "../src/modules/users/loginEmail.js";

test("the name becomes a lowercase address without spaces or symbols", () => {
  assert.equal(slugifyName("Digvijay Karande"), "digvijaykarande");
  assert.equal(slugifyName("  Rohan  "), "rohan");
  assert.equal(slugifyName("Anne-Marie O'Neil"), "annemarieoneil");
});

test("accents are removed and names with no latin letters give an empty result", () => {
  assert.equal(slugifyName("José Álvarez"), "josealvarez");
  assert.equal(slugifyName("अमित"), "");
});

test("each role has its own domain", () => {
  assert.equal(loginDomainFor("intern"), "inter-loyanox.com");
  assert.equal(loginDomainFor("mentor"), "mentor-loyanox.com");
  assert.equal(loginDomainFor("admin"), "admin-loyanox.com");
  assert.equal(loginDomainFor("project_manager"), "admin-loyanox.com");
  assert.equal(loginDomainFor("super_admin"), "super-loyanox.com");
});

test("a number is added only when the address is taken", () => {
  assert.equal(pickFreeLocalPart("rohan", new Set()), "rohan");
  assert.equal(pickFreeLocalPart("rohan", new Set(["rohan"])), "rohan2");
  assert.equal(pickFreeLocalPart("rohan", new Set(["rohan", "rohan2", "rohan3"])), "rohan4");
});
