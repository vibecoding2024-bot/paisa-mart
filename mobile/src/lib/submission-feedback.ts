import { toast } from './toast-store';

/** Exact wording requested for every successful application submit. */
export const SUBMISSION_SUCCESS_MESSAGE = 'Details submitted successfully. We will contact you shortly.';

/** Shows the success toast. Call only after the server has confirmed the application. */
export function announceSubmissionSuccess() {
  toast.success(SUBMISSION_SUCCESS_MESSAGE);
}
