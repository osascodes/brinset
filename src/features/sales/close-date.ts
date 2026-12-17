export function closeDateControls(pending: boolean) {
  return { dateDisabled: false, submitDisabled: pending };
}
