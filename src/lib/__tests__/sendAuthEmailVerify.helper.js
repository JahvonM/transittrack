// The hook's own signature check (base44/functions/sendAuthEmail), for tests
// that need to know a call would be accepted.
import { load, mock } from "../../../security-tests/helpers.js";
const hook = load("sendAuthEmail", mock(null), ["signedBySupabase"]);
export const signedBySupabase = hook.signedBySupabase;
