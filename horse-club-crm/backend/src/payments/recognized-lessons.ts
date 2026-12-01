// Reclassification/unlink entries also change the number of consumed visits.
export function recognizedLessonDelta(type: string): number {
  if (['REVENUE_RECOGNITION', 'MEMBERSHIP_REVENUE_RECOGNITION', 'UNLINK_MEMBERSHIP_CANCEL_REVERSAL'].includes(type)) return 1;
  if (['REVENUE_REVERSAL', 'MEMBERSHIP_REVENUE_REVERSAL', 'UNLINK_MEMBERSHIP_REVERSAL'].includes(type)) return -1;
  return 0;
}
