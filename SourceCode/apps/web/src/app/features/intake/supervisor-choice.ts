/** Increment 84: the supervisor the intake worker chose last time, remembered in this browser only. */
const SUPERVISOR_KEY = 'ccwis.intake.supervisor';
export const remember = (id: string) => {
  try {
    localStorage.setItem(SUPERVISOR_KEY, id);
  } catch {
    // why: storage can be unavailable; the choice still applies to this report.
  }
};
export const remembered = () => {
  try {
    return localStorage.getItem(SUPERVISOR_KEY);
  } catch {
    return null;
  }
};
