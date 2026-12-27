import test from "node:test";
import assert from "node:assert/strict";
import { FEEDBACK_STATUS, SUBMISSION_STATUS as S } from "../src/config/constants.js";
import { Feedback } from "../src/modules/feedback/feedback.model.js";
import { Submission } from "../src/modules/submissions/submission.model.js";
import { applyStepReviewToSubmission } from "../src/modules/submissions/stepSubmissionSync.js";

/** Replaces model methods for one test and puts the originals back afterwards. */
function stub(t, model, name, fn) {
  const original = model[name];
  model[name] = fn;
  t.after(() => {
    model[name] = original;
  });
}

function fakeSubmission(status = S.PENDING) {
  return {
    status,
    feedback: "",
    reviews: [],
    versions: [{ status }],
    saved: 0,
    async save() {
      this.saved += 1;
    },
  };
}

test("approving a step approves the submission that was waiting on it", async (t) => {
  const submission = fakeSubmission();
  let filter;
  let feedbackUpdate;
  stub(t, Submission, "findOne", async (f) => {
    filter = f;
    return submission;
  });
  stub(t, Feedback, "updateOne", async (f, u) => {
    feedbackUpdate = { f, u };
  });

  await applyStepReviewToSubmission({ submission: "sub1" }, { approved: true, note: "Looks good", reviewerId: "mentor1" });

  assert.deepEqual(filter, { _id: "sub1", status: S.PENDING }); // never touches an already-reviewed one
  assert.equal(submission.status, S.APPROVED);
  assert.equal(submission.feedback, "Looks good");
  assert.equal(submission.reviewedBy, "mentor1");
  assert.equal(submission.versions[0].status, S.APPROVED);
  assert.equal(submission.reviews.length, 1);
  assert.equal(submission.reviews[0].status, S.APPROVED);
  assert.equal(submission.reviews[0].rating, undefined); // no invented rating
  assert.equal(submission.saved, 1);
  assert.equal(feedbackUpdate.u.$set.status, FEEDBACK_STATUS.RESOLVED);
});

test("sending a step back marks the submission as needing changes", async (t) => {
  const submission = fakeSubmission();
  let feedbackUpdate;
  stub(t, Submission, "findOne", async () => submission);
  stub(t, Feedback, "updateOne", async (f, u) => {
    feedbackUpdate = u;
  });

  await applyStepReviewToSubmission({ submission: "sub1" }, { approved: false, note: "Add tests", reviewerId: "m1" });

  assert.equal(submission.status, S.CHANGES_REQUESTED);
  assert.equal(submission.feedback, "Add tests");
  assert.equal(feedbackUpdate.$set.status, FEEDBACK_STATUS.ACTION_REQUIRED);
});

test("a missing note gets a default message", async (t) => {
  const submission = fakeSubmission();
  stub(t, Submission, "findOne", async () => submission);
  stub(t, Feedback, "updateOne", async () => {});
  await applyStepReviewToSubmission({ submission: "s" }, { approved: true, note: "  ", reviewerId: "m" });
  assert.match(submission.feedback, /Approved/);
});

test("nothing changes when no submission is waiting", async (t) => {
  let feedbackCalls = 0;
  stub(t, Submission, "findOne", async () => null); // already reviewed, withdrawn or deleted
  stub(t, Feedback, "updateOne", async () => {
    feedbackCalls += 1;
  });
  const result = await applyStepReviewToSubmission({ submission: "sub1" }, { approved: true, reviewerId: "m" });
  assert.equal(result, null);
  assert.equal(feedbackCalls, 0);
});

test("a step with no linked submission is ignored", async (t) => {
  let called = false;
  stub(t, Submission, "findOne", async () => {
    called = true;
    return null;
  });
  assert.equal(await applyStepReviewToSubmission({}, { approved: true, reviewerId: "m" }), null);
  assert.equal(called, false);
});
