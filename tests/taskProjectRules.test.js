import test from "node:test";
import assert from "node:assert/strict";
import { User } from "../src/modules/users/user.model.js";
import { Project } from "../src/modules/projects/project.model.js";
import { assertCanCreateTask } from "../src/modules/tasks/task.service.js";

/** Something Mongoose-query-like: chainable and awaitable. */
const query = (value) => ({
  select() {
    return this;
  },
  lean: () => Promise.resolve(value),
  then: (res, rej) => Promise.resolve(value).then(res, rej),
});

function stub(t, model, name, fn) {
  const original = model[name];
  model[name] = fn;
  t.after(() => {
    model[name] = original;
  });
}

const mentor = { _id: "m1", role: "mentor" };
const otherMentor = { _id: "m2", role: "mentor" };
const admin = { _id: "a1", role: "admin" };
const pm = { _id: "p1", role: "project_manager" };

/** Interns i1 and i2 exist; project "Alpha" belongs to mentor m1 and has only i1 on it. */
function setup(t) {
  const interns = { i1: "Asha", i2: "Ravi" };
  stub(t, User, "find", (q) => {
    const ids = q._id.$in.map(String);
    return query(ids.filter((id) => interns[id]).map((id) => ({ _id: id, name: interns[id] })));
  });
  stub(t, Project, "findById", (id) =>
    query(id === "alpha" ? { _id: "alpha", name: "Alpha", assignees: ["i1"], mentor: "m1", projectManager: "p1" } : null),
  );
}

const rejectsWith = (promise, code, message) =>
  assert.rejects(promise, (err) => {
    const found = err.code ?? err.details?.code;
    assert.equal(found, code);
    if (message) assert.match(err.message, message);
    return true;
  });

test("a mentor can give a project's task to an intern who is on that project", async (t) => {
  setup(t);
  await assertCanCreateTask(mentor, { projectId: "alpha", assigneeIds: ["i1"] });
});

test("a mentor cannot use a task to put another intern on a project", async (t) => {
  setup(t);
  await rejectsWith(
    assertCanCreateTask(mentor, { projectId: "alpha", assigneeIds: ["i1", "i2"] }),
    "INTERN_NOT_ON_PROJECT",
    /Ravi.*Only an admin can add interns/s,
  );
});

test("a mentor cannot add tasks to a project they do not mentor", async (t) => {
  setup(t);
  await rejectsWith(assertCanCreateTask(otherMentor, { projectId: "alpha", assigneeIds: ["i1"] }), "FORBIDDEN");
});

test("the project membership rule applies to admins and project managers too", async (t) => {
  setup(t);
  await rejectsWith(assertCanCreateTask(admin, { projectId: "alpha", assigneeIds: ["i2"] }), "INTERN_NOT_ON_PROJECT");
  await rejectsWith(assertCanCreateTask(pm, { projectId: "alpha", assigneeIds: ["i2"] }), "INTERN_NOT_ON_PROJECT");
  await assertCanCreateTask(admin, { projectId: "alpha", assigneeIds: ["i1"] });
  await assertCanCreateTask(pm, { projectId: "alpha", assigneeIds: ["i1"] });
});

test("a task with no project can go to any active intern", async (t) => {
  setup(t);
  await assertCanCreateTask(mentor, { projectId: null, assigneeIds: ["i1", "i2"] });
});

test("an unknown project is refused", async (t) => {
  setup(t);
  await rejectsWith(assertCanCreateTask(admin, { projectId: "nope", assigneeIds: ["i1"] }), "INVALID_PROJECT");
});

test("a project task can be created without naming interns", async (t) => {
  setup(t);
  await assertCanCreateTask(mentor, { projectId: "alpha" });
});
