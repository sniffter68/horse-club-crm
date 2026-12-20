import { API_URL, httpClient } from '../../httpClient'
import { isUuid } from '../../uuid'
import { isMembershipActive } from '../memberships/activity'
import type { ClientWithMemberships, Lesson } from './types'

export function canPayLessonWithMembership(lesson: Lesson): boolean {
  return Boolean(lesson.service.allowMembership) && canConvertLessonToMembership(lesson)
}

export function canConvertLessonToMembership(lesson: Lesson): boolean {
  const booking = lesson.bookings[0]
  return lesson.status !== 'CANCELLED' && lesson.paymentStatus === 'UNPAID'
    && lesson.bookings.length === 1 && lesson.pricePerPerson == null
    && !booking.membership && !booking.membershipId && !booking.isPaid
    && Number(lesson.prepaymentAmount ?? 0) === 0 && Number(lesson.finalPaymentAmount ?? 0) === 0
    && Number(booking.prepaymentAmount ?? 0) === 0 && Number(booking.finalPaymentAmount ?? 0) === 0
    && !booking.payments?.some(payment => payment.status === 'PAID')
}

export async function loadLessonMemberships(lesson: Lesson, signal?: AbortSignal) {
  const clientId = lesson.bookings[0]?.client.id
  if (!isUuid(clientId)) throw new Error('Некорректный идентификатор клиента')
  const { data } = await httpClient.get<ClientWithMemberships>(`${API_URL}/clients/${clientId}`, { signal })
  const now = Date.now()
  const start = +new Date(lesson.startTime)
  const memberships = data.memberships.filter(m => isUuid(m.id) && isMembershipActive(m, now)
    && m.type === 'fixed_lessons' && m.remainedLessons > 0 && (!m.serviceId || m.serviceId === lesson.service.id)
    && (!m.validFrom || +new Date(m.validFrom) <= now) && +new Date(m.validUntil) >= now
    && (start <= now || ((!m.validFrom || +new Date(m.validFrom) <= start) && +new Date(m.validUntil) >= +new Date(lesson.endTime))))
  return { memberships, now }
}

export async function payLessonWithMembership(lessonId: string, membershipId: string) {
  if (!isUuid(lessonId) || !isUuid(membershipId)) throw new Error('Выберите корректный абонемент')
  const { data } = await httpClient.post<Lesson>(`${API_URL}/lessons/${lessonId}/pay-with-membership`, { membershipId })
  window.dispatchEvent(new Event('cash-desk-paid'))
  return data
}
