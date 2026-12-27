import { ApiError } from "../../utils/ApiError.js";
import { ROLES, TASK_STATUS } from "../../config/constants.js";
import { escapeRegex, skipOf } from "../../utils/pagination.js";
import { idOf } from "../../utils/serialize.js";
import { nextCode } from "../common/counter.model.js";
import { reviewerIdsFor, scopeFilter } from "../common/scope.js";
import { User } from "../users/user.model.js";
import { Project } from "../projects/project.model.js";
import { applyStepReviewToSubmission } from "../submissions/stepSubmissionSync.js";
import { recalcProjectProgress } from "../projects/project.progress.js";
import { notify } from "../notifications/notification.service.js";
import { logActivity } from "../admin/activity.service.js";
import { Task } from "./task.model.js";
import { serializeTask } from "./task.serializer.js";
import { STEP_STATE, stepStates, taskStatusOf } from "./taskSteps.js";

const POPULATE = [
  { path: "project", select: "name code" },
  { path: "assignees", select: "name code email role avatar" },
  { path: "createdBy", select: "name code email role avatar" },
];

const taskLink = (task) => `/dashboard/my-projects?task=${idOf(task)}`;

/* ------------------------------- loading ------------------------------ */

async function findScoped(user, id) {
  const scope = await scopeFilter(user, "tasks");
  const task = await Task.findOne({ _id: id, ...scope });
  // 404 (not 403) so ids of other people's records are not revealed.
  if (!task) throw ApiError.notFound("Task not found");
  return task;
}

const reload = async (id) => serializeTask(await Task.findById(id).populate(POPULATE).lean());

/** Admin / Super Admin: always. PM / Mentor: tasks they created or that belong to their interns (the scope already filtered). */
function assertCanManage(user, _task) {
  if ([ROLES.SUPER_ADMIN, ROLES.ADMIN, ROLES.PROJECT_MANAGER, ROLES.MENTOR].includes(user.role)) return;
  throw ApiError.forbidden("Only mentors, project managers, and admins can change tasks", { code: "FORBIDDEN" });
}

/** Re-derive status + project progress after any change to the steps. */
export async function syncTask(task) {
  task.status = taskStatusOf(task.steps);
  await task.save();
  await recalcProjectProgress(task.project);
  return task;
}

async function resolveAssignees(ids) {
  const unique = [...new Set(ids)];
  const interns = await User.find({ _id: { $in: unique }, role: ROLES.INTERN, isActive: true }).select("_id");
  if (interns.length !== unique.length) {
    throw ApiError.unprocessable("One or more assignees are not active interns", {
      code: "INVALID_ASSIGNEES",
    });
  }
  return interns.map((i) => i._id);
}

const PROJECT_FIELDS = "_id name assignees mentor projectManager";

/**
 * Loads the project a task is being attached to. Admins and project managers can use any project;
 * a mentor only the projects they are the mentor (or project manager) of.
 */
async function assertProject(user, projectId) {
  if (!projectId) return null;
  const project = await Project.findById(projectId).select(PROJECT_FIELDS);
  if (!project) throw ApiError.unprocessable("Project not found", { code: "INVALID_PROJECT" });
  if (user.role === ROLES.MENTOR) {
    const mine = [project.mentor, project.projectManager].some((id) => id && String(id) === String(user._id));
    if (!mine) {
      throw ApiError.forbidden("You can only add tasks to projects you mentor", { code: "FORBIDDEN" });
    }
  }
  return project;
}

/** Active interns an admin assigned to the project: the people a project task is for. */
async function internIdsOf(project) {
  if (!project?.assignees?.length) return [];
  return User.find({ _id: { $in: project.assignees }, role: ROLES.INTERN, isActive: true }).distinct("_id");
}

/**
 * Only admins decide who is on a project, and a task must not be a way around that: the interns who
 * get a task on a project have to be on that project already.
 */
async function assertInternsOnProject(project, internIds) {
  if (!project) return;
  const onProject = new Set((project.assignees ?? []).map(String));
  const missing = [...new Set(internIds.map(String))].filter((id) => !onProject.has(id));
  if (!missing.length) return;
  const people = await User.find({ _id: { $in: missing } }).select("name").lean();
  const names = people.map((u) => u.name).join(", ");
  throw ApiError.unprocessable(
    `${names || "Some interns"} ${missing.length === 1 ? "is" : "are"} not assigned to ${project.name}. ` +
      "Only an admin can add interns to a project.",
    { code: "INTERN_NOT_ON_PROJECT" },
  );
}

/* -------------------------------- queries ----------------------------- */

export async function list(user, query) {
  const scope = await scopeFilter(user, "tasks");
  const filter = { ...scope };
  if (query.status) filter.status = query.status;
  if (query.project) filter.project = query.project;
  if (query.assignee) filter.assignees = query.assignee;
  if (query.search) filter.title = { $regex: escapeRegex(query.search), $options: "i" };

  const [items, total] = await Promise.all([
    Task.find(filter)
      .sort({ createdAt: -1 })
      .skip(skipOf(query))
      .limit(query.limit)
      .populate(POPULATE)
      .lean(),
    Task.countDocuments(filter),
  ]);
  return { items: items.map(serializeTask), total };
}

export async function getById(user, id) {
  await findScoped(user, id);
  return reload(id);
}

/* ------------------------------- mutations ---------------------------- */

/** Runs the checks of `create` without writing anything, so a caller can fail before changing other records. */
export async function assertCanCreateTask(user, { projectId, assigneeIds = [] }) {
  assertCanManage(user, null);
  const [assignees, project] = await Promise.all([resolveAssignees(assigneeIds), assertProject(user, projectId)]);
  await assertInternsOnProject(project, assignees);
}

export async function create(user, input) {
  assertCanManage(user, null);
  const projectDoc = await assertProject(user, input.projectId);
  // A project task belongs to the whole project team; naming interns is only for tasks outside a project.
  const explicit = input.assigneeIds ?? [];
  let assignees;
  if (explicit.length) {
    assignees = await resolveAssignees(explicit);
    await assertInternsOnProject(projectDoc, assignees);
  } else {
    assignees = await internIdsOf(projectDoc);
  }
  const project = projectDoc?._id ?? null;

  const task = await Task.create({
    code: await nextCode("task", "TASK"),
    title: input.title,
    project,
    assignees,
    instructions: input.instructions,
    priority: input.priority,
    dueDate: input.dueDate ?? undefined,
    steps: input.steps.map((text) => ({ text })),
    resources: [...(input.resources ?? []), ...(input.resource ? [input.resource] : [])].map((r) => ({
      ...r,
      uploadedBy: user._id,
    })),
    createdBy: user._id,
    status: TASK_STATUS.TODO,
  });
  await recalcProjectProgress(project);

  await notify(assignees, {
    type: "task-assigned",
    title: "New task assigned",
    description: `${task.title} was assigned to you.`,
    category: "Mentor activity",
    accent: "blue",
    actionLabel: "View task",
    link: taskLink(task),
  });
  await logActivity({
    type: "task-assigned",
    title: `${task.title} assigned`,
    detail: `${assignees.length} intern${assignees.length === 1 ? "" : "s"}`,
    actor: user,
    task: task._id,
    project,
  });
  return reload(task._id);
}

export async function update(user, id, input) {
  const task = await findScoped(user, id);
  assertCanManage(user, task);

  const previousProject = task.project;
  const newlyAssigned = [];
  if (input.title !== undefined) task.title = input.title;
  if (input.instructions !== undefined) task.instructions = input.instructions;
  if (input.priority !== undefined) task.priority = input.priority;
  if (input.dueDate !== undefined) task.dueDate = input.dueDate ?? undefined;

  // The project the task belongs to once this update is applied.
  let project = null;
  if (input.projectId !== undefined) {
    project = await assertProject(user, input.projectId);
    if (String(previousProject ?? "") !== String(project?._id ?? "")) task.order = undefined;
    task.project = project?._id ?? null;
  } else if (input.assigneeIds !== undefined && task.project) {
    project = await Project.findById(task.project).select(PROJECT_FIELDS);
  }
  const projectChanged = String(previousProject ?? "") !== String(task.project ?? "");

  if (input.assigneeIds !== undefined) {
    const next = await resolveAssignees(input.assigneeIds);
    const before = new Set(task.assignees.map(String));
    newlyAssigned.push(...next.filter((a) => !before.has(String(a))));
    // Moving a task to another project re-checks everyone; otherwise only the interns being added.
    await assertInternsOnProject(project, projectChanged ? next : newlyAssigned);
    task.assignees = next;
  } else if (projectChanged) {
    await assertInternsOnProject(project, task.assignees);
  }
  await task.save();

  await Promise.all([
    recalcProjectProgress(task.project),
    String(previousProject ?? "") !== String(task.project ?? "")
      ? recalcProjectProgress(previousProject)
      : null,
  ]);
  if (newlyAssigned.length) {
    await notify(newlyAssigned, {
      type: "task-assigned",
      title: "New task assigned",
      description: `${task.title} was assigned to you.`,
      category: "Mentor activity",
      accent: "blue",
      actionLabel: "View task",
      link: taskLink(task),
    });
  }
  return reload(task._id);
}

export async function remove(user, id) {
  const task = await findScoped(user, id);
  assertCanManage(user, task);
  await task.deleteOne();
  await recalcProjectProgress(task.project);
  await logActivity({ type: "task-deleted", title: `${task.title} deleted`, actor: user });
}

/** Saves the drag-and-drop order of a project's tasks. */
export async function reorder(user, { projectId, taskIds }) {
  assertCanManage(user, null);
  await assertProject(user, projectId); // a mentor can only reorder their own projects
  const unique = [...new Set(taskIds)];
  const found = await Task.countDocuments({ _id: { $in: unique }, project: projectId });
  if (found !== unique.length) {
    throw ApiError.unprocessable("Some tasks are not part of this project", { code: "INVALID_TASKS" });
  }
  await Task.bulkWrite(
    unique.map((id, index) => ({
      updateOne: { filter: { _id: id, project: projectId }, update: { $set: { order: index + 1 } } },
    })),
    { timestamps: false },
  );
}

/* --------------------------------- steps ------------------------------ */

function findStep(task, stepId) {
  const step = task.steps.id(stepId);
  if (!step) throw ApiError.notFound("Step not found");
  return step;
}

export async function addStep(user, id, { text }) {
  const task = await findScoped(user, id);
  assertCanManage(user, task);
  task.steps.push({ text });
  await syncTask(task); // a finished task becomes "In progress" again
  return reload(id);
}

export async function updateStep(user, id, stepId, { text }) {
  const task = await findScoped(user, id);
  assertCanManage(user, task);
  const step = findStep(task, stepId);
  if (step.done) {
    throw ApiError.conflict("A step that was already completed cannot be edited", { code: "STEP_LOCKED" });
  }
  step.text = text;
  await task.save();
  return reload(id);
}

export async function removeStep(user, id, stepId) {
  const task = await findScoped(user, id);
  assertCanManage(user, task);
  const step = findStep(task, stepId);
  if (step.done) {
    throw ApiError.conflict("A step that was already completed cannot be removed", { code: "STEP_LOCKED" });
  }
  task.steps.pull(stepId);
  await syncTask(task);
  return reload(id);
}

/** Intern marks the current step as finished without attaching a submission. */
export async function completeStep(user, id, stepId) {
  if (user.role !== ROLES.INTERN) throw ApiError.forbidden("Only the assigned intern can complete a step");
  const task = await findScoped(user, id);
  const step = findStep(task, stepId);
  const index = task.steps.findIndex((s) => idOf(s) === idOf(step));
  if (stepStates(task.steps)[index] !== STEP_STATE.CURRENT) {
    throw ApiError.conflict("Finish the previous step first", { code: "STEP_NOT_AVAILABLE" });
  }
  step.done = true;
  step.approved = false;
  step.changesRequested = false;
  step.completedAt = new Date();
  // Finished without a submission: an older submission that was sent back no longer describes this step.
  step.submission = undefined;
  await syncTask(task);

  const reviewers = await reviewerIdsFor(task.assignees, [task.createdBy]);
  await notify(reviewers, {
    type: "step-completed",
    title: "A step is waiting for review",
    description: `${user.name} finished "${step.text}" in ${task.title}.`,
    category: "Review queue",
    accent: "amber",
    actionLabel: "Review",
    link: "/mentor/submissions",
  });
  return reload(id);
}

/** Mentor/admin approves the step that is waiting for review, which unlocks the next one. */
export async function approveStep(user, id, stepId, { note }) {
  const task = await findScoped(user, id);
  assertCanManage(user, task);
  const step = findStep(task, stepId);
  if (!step.done || step.approved) {
    throw ApiError.conflict("This step is not waiting for review", { code: "STEP_NOT_IN_REVIEW" });
  }
  step.approved = true;
  step.changesRequested = false;
  step.reviewNote = note || undefined;
  step.approvedAt = new Date();
  step.approvedBy = user._id;
  await syncTask(task);
  await applyStepReviewToSubmission(step, { approved: true, note, reviewerId: user._id });

  const finished = task.status === TASK_STATUS.DONE;
  await notify(task.assignees, {
    type: "step-approved",
    title: finished ? "Task completed" : "Step approved",
    description: finished
      ? `${task.title} is complete. Great work!`
      : `"${step.text}" was approved. The next step is unlocked.`,
    category: "Mentor activity",
    accent: "emerald",
    actionLabel: "View task",
    link: taskLink(task),
  });
  await logActivity({
    type: "step-approved",
    title: `${step.text} approved`,
    detail: task.title,
    actor: user,
    task: task._id,
  });
  return reload(id);
}

/** Mentor/admin sends a finished step back; the intern has to redo it. */
export async function requestChanges(user, id, stepId, { note }) {
  const task = await findScoped(user, id);
  assertCanManage(user, task);
  const step = findStep(task, stepId);
  if (!step.done || step.approved) {
    throw ApiError.conflict("This step is not waiting for review", { code: "STEP_NOT_IN_REVIEW" });
  }
  step.done = false;
  step.approved = false;
  step.changesRequested = true;
  step.reviewNote = note;
  await syncTask(task);
  await applyStepReviewToSubmission(step, { approved: false, note, reviewerId: user._id });

  await notify(task.assignees, {
    type: "changes-requested",
    title: "Changes requested",
    description: `"${step.text}" needs another pass: ${note}`.slice(0, 480),
    category: "Mentor activity",
    accent: "rose",
    actionLabel: "View task",
    link: taskLink(task),
  });
  return reload(id);
}
