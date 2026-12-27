import test from "node:test";
import assert from "node:assert/strict";
import { createTaskBody } from "../src/modules/tasks/task.schema.js";
import { scopeFilter } from "../src/modules/common/scope.js";
import { User } from "../src/modules/users/user.model.js";
import { Task } from "../src/modules/tasks/task.model.js";
import { Project } from "../src/modules/projects/project.model.js";

const ID = "64b7f0f2a1b2c3d4e5f60718";

test("a project task needs only a title and a project", () => {
  const parsed = createTaskBody.safeParse({ title: "Build the login page", projectId: ID, steps: ["Design", "Build"] });
  assert.equal(parsed.success, true);
  assert.deepEqual(parsed.data.assigneeIds, []);
});

test("a task outside a project still needs at least one intern", () => {
  const parsed = createTaskBody.safeParse({ title: "Read the handbook" });
  assert.equal(parsed.success, false);
  assert.equal(parsed.error.issues[0].path[0], "projectId");
  assert.equal(createTaskBody.safeParse({ title: "Read the handbook", assigneeIds: [ID] }).success, true);
});

/** Makes Model.find(...).distinct(...) return fixed values for the scope loaders. */
function stubFinds(t, { internIds = [], projectIds = [] }) {
  const chain = (values) => ({ distinct: () => Promise.resolve(values) });
  const originals = [User.find, Task.find, Project.find];
  User.find = () => chain(internIds);
  Task.find = () => chain([]);
  // Project.find is asked for intern ids (assignees) and for project ids (_id).
  Project.find = () => ({ distinct: (field) => Promise.resolve(field === "_id" ? projectIds : []) });
  t.after(() => {
    [User.find, Task.find, Project.find] = originals;
  });
}

test("a mentor sees the tasks of the projects they mentor, even with no interns yet", async (t) => {
  stubFinds(t, { projectIds: ["p1", "p2"] });
  const scope = await scopeFilter({ _id: "mentor-scope-1", role: "mentor" }, "tasks");
  assert.ok(scope.$or.some((c) => c.project?.$in?.join() === "p1,p2"));
});

test("a project manager sees every task that belongs to a project", async (t) => {
  stubFinds(t, {});
  const scope = await scopeFilter({ _id: "pm-scope-1", role: "project_manager" }, "tasks");
  assert.ok(scope.$or.some((c) => c.project && "$ne" in c.project && c.project.$ne === null));
});

test("an intern only sees tasks assigned to them", async () => {
  const scope = await scopeFilter({ _id: "intern-1", role: "intern" }, "tasks");
  assert.deepEqual(scope, { assignees: "intern-1" });
});
