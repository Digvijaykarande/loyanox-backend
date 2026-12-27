import test from "node:test";
import assert from "node:assert/strict";
import { linkForRole } from "../src/modules/notifications/notification.link.js";

test("a link already inside the recipient's area is unchanged", () => {
  assert.equal(linkForRole("/mentor/submissions", "mentor"), "/mentor/submissions");
  assert.equal(linkForRole("/dashboard/tasks?task=abc", "intern"), "/dashboard/my-projects?task=abc");
});

test("review links are moved into the reviewer's own area", () => {
  assert.equal(linkForRole("/mentor/submissions", "project_manager"), "/pm/submissions");
  assert.equal(linkForRole("/mentor/submissions", "admin"), "/admin/submissions");
  assert.equal(linkForRole("/mentor/projects", "super_admin"), "/admin/projects");
  assert.equal(linkForRole("/mentor/tasks", "project_manager"), "/pm/projects");
});

test("a page the role does not have falls back to that role's home", () => {
  assert.equal(linkForRole("/mentor/feedback", "admin"), "/admin");
  assert.equal(linkForRole("/mentor/storage", "project_manager"), "/pm");
  assert.equal(linkForRole("/mentor", "project_manager"), "/pm");
});

test("intern and staff pages with different names map to each other", () => {
  assert.equal(linkForRole("/dashboard/my-projects", "mentor"), "/mentor/projects");
  assert.equal(linkForRole("/mentor/submissions", "intern"), "/dashboard/submit-work");
});

test("the query string is kept and empty or foreign links are handled", () => {
  assert.equal(linkForRole("/dashboard/tasks?task=1", "mentor"), "/mentor/projects?task=1");
  assert.equal(linkForRole("", "mentor"), "");
  assert.equal(linkForRole(undefined, "mentor"), "");
  assert.equal(linkForRole("https://example.com/x", "mentor"), "");
});
