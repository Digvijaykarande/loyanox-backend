import { FEEDBACK_STATUS, SUBMISSION_STATUS as S } from "../../config/constants.js";
import { Feedback } from "../feedback/feedback.model.js";
import { Submission } from "./submission.model.js";

/**
 * A task step and the submission linked to it are two views of the same review. Reviewing the
 * submission already updates the step (see submission.service). This is the other direction: when a
 * step is approved or sent back straight from the task, the submission that was waiting on that step
 * must get the same decision, or it stays "Pending" in the review queue after the work was reviewed.
 *
 * Only a submission that is still waiting for review is changed; an earlier decision is never overwritten.
 */
export async function applyStepReviewToSubmission(step, { approved, note, reviewerId }) {
  if (!step?.submission) return null;
  const submission = await Submission.findOne({ _id: step.submission, status: S.PENDING });
  if (!submission) return null;

  const status = approved ? S.APPROVED : S.CHANGES_REQUESTED;
  const text = String(note ?? "").trim() || (approved ? "Approved. Great work." : "Please review the notes and resubmit.");

  submission.status = status;
  submission.feedback = text;
  submission.reviewedAt = new Date();
  submission.reviewedBy = reviewerId;
  submission.reviews.unshift({ status, note: text, reviewer: reviewerId });
  if (submission.versions[0]) submission.versions[0].status = status;
  await submission.save();

  // An earlier review of this submission may already have a feedback record; keep its status in line.
  await Feedback.updateOne(
    { submission: submission._id },
    { $set: { status: approved ? FEEDBACK_STATUS.RESOLVED : FEEDBACK_STATUS.ACTION_REQUIRED } },
  );
  return submission;
}
