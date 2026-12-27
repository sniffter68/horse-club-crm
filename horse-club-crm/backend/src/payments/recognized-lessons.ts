// Reclassification/unlink entries also change the number of consumed visits.
export function recognizedLessonDelta(type: string): number {
  if (['NO_SHOW_VISIT', 'REVENUE_RECOGNITION', 'MEMBERSHIP_REVENUE_RECOGNITION', 'UNLINK_MEMBERSHIP_CANCEL_REVERSAL'].includes(type)) return 1;
  if (['NO_SHOW_VISIT_REVERSAL', 'REVENUE_REVERSAL', 'MEMBERSHIP_REVENUE_REVERSAL', 'UNLINK_MEMBERSHIP_REVERSAL'].includes(type)) return -1;
  return 0;
}
