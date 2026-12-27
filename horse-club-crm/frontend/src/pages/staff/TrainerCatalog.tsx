import { useEffect, useState } from 'react'
import { getMediaUrl } from '../../apiUrl'
import { Alert, Avatar, Button, Card, Drawer, Empty, Spin, Tag, Typography } from 'antd'
import { DateTime } from 'luxon'
import { ClubIcon } from '../../components/ClubIcon'
import { API_URL, httpClient, toHttpError } from '../../httpClient'
import { isUuid } from '../../uuid'
import { ProfileHeader, ProfileSection, ProfileFields } from '../cards/ProfileDetails'
import { personName } from '../cards/format'
import { statuses, type Lesson } from '../schedule/types'
import { trainerServiceSettings } from './specialization'
import { trainerRateLabel } from './trainerRate'
import { shiftLabel, shiftInterval, type PageData, type Shift, type Staff } from './types'

const zone = 'Europe/Moscow'
const time = (value: string) => DateTime.fromISO(value, { zone }).toFormat('HH:mm')
const duration = (row: Lesson) => Math.max(0, Math.round(DateTime.fromISO(row.endTime).diff(DateTime.fromISO(row.startTime), 'minutes').minutes))
const directions = (person: Staff) => person.user?.trainer
  ? trainerServiceSettings.filter(({ key }) => person.user?.trainer?.[key] !== false).map(({ title }) => title) : []
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()

function TrainerAvatar({ person, size = 56 }: { person: Staff; size?: number }) {
  return <Avatar size={size} className="trainer-avatar" src={getMediaUrl(person.user?.trainer?.imageUrl)}>{initials(person.fullName)}</Avatar>
}

function StaffStatus({ person }: { person: Staff }) {
  return <Tag bordered={false} className={`crm-tag crm-tag--${!person.isActive ? 'danger' : person.shifts?.length ? 'success' : 'accent'}`}>{!person.isActive ? 'В архиве' : person.shifts?.length ? 'На смене' : 'Не на смене'}</Tag>
}

function TrainerProfile({ person, day, lessons, lessonError, lessonLoading, scheduleAllowed, onClose, onEdit, onShifts }: {
  person: Staff; day: string; lessons?: Lesson[]; lessonError?: string; lessonLoading: boolean; scheduleAllowed: boolean; onClose: () => void; onEdit?: () => void; onShifts: () => void
}) {
  const monday = DateTime.fromISO(day, { zone }).startOf('week')
  const weekStart = monday.toISODate()!, weekEnd = monday.plus({ days: 6 }).toISODate()!
  const [shifts, setShifts] = useState<Shift[]>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    const controller = new AbortController()
    if (!isUuid(person.id)) return
    void httpClient.get<PageData<Shift>>(`${API_URL}/staff/shifts`, { params: { staffId: person.id, from: weekStart, to: weekEnd, pageSize: 100 }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setShifts(data.data) })
      .catch(cause => { if (!controller.signal.aborted) setError(toHttpError(cause).message) })
    return () => controller.abort()
  }, [person.id, weekStart, weekEnd])
  const active = lessons?.filter(row => row.status === 'SCHEDULED' || row.status === 'COMPLETED')
  return <Drawer open width={780} title="Карточка тренера" onClose={onClose} className="trainer-profile-drawer" extra={onEdit && <Button onClick={onEdit}>Редактировать</Button>}>
    <div className="trainer-profile-stack">
      <ProfileHeader title="Тренер" name={person.fullName} avatar={<TrainerAvatar person={person} size={76} />} badges={<StaffStatus person={person} />} />
      <ProfileSection title="Контакты и специализация" icon="trainer">
        <ProfileFields items={[
          { label: 'Должность', value: person.roleTitle },
          { label: 'Телефон', value: person.phone || 'Не указан' },
          { label: 'Направления', value: directions(person).join(', ') || 'Не указаны' },
          { label: 'Ставка тренера', value: trainerRateLabel(person) },
        ]} />
      </ProfileSection>
      <ProfileSection title={`Занятия · ${DateTime.fromISO(day, { zone }).toFormat('dd.MM.yyyy')}`} icon="riding">
        {!person.user?.trainerId ? <Typography.Text type="secondary">Карточка не связана с тренером в расписании</Typography.Text> : !scheduleAllowed ? <Typography.Text type="secondary">Нет доступа к расписанию</Typography.Text> : lessonError ? <Alert type="error" message="Не удалось загрузить занятия" description={lessonError} /> : lessonLoading || !lessons ? <Spin /> : <>
          <div className="trainer-day-metrics"><span><strong>{active?.length ?? 0}</strong> занятий</span><span><strong>{active?.reduce((sum, row) => sum + duration(row), 0) ?? 0}</strong> мин</span></div>
          {lessons.length ? <div className="trainer-lessons">{lessons.map(row => <div key={row.id}><div><strong>{time(row.startTime)}–{time(row.endTime)}</strong><small>{row.service.title || row.service.name}</small></div><div>{row.bookings.map(booking => <span key={booking.id}>{personName(booking.client)}{booking.horse ? ` · ${booking.horse.name}` : ''}</span>)}</div><Tag bordered={false} className={`crm-tag crm-tag--${statuses[row.status].badge}`}>{statuses[row.status].label}</Tag></div>)}</div> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Занятий на этот день нет" />}
        </>}
      </ProfileSection>
      <ProfileSection title="График текущей недели" icon="calendar">
        {error ? <Alert type="error" message="Не удалось загрузить график" description={error} /> : !shifts ? <Spin /> : <div className="trainer-week">{Array.from({ length: 7 }, (_, index) => {
          const date = monday.plus({ days: index }), key = date.toISODate()
          const shift = shifts.find(row => row.date.slice(0, 10) === key)
          return <div key={key} className={key === day ? 'trainer-week-today' : undefined}><span>{date.setLocale('ru').toFormat('cccc, dd.MM')}</span><strong>{shift ? `${shiftInterval(shift) === '—' ? '' : shiftInterval(shift) + ' · '}${shiftLabel(shift)}` : 'Не запланировано'}</strong></div>
        })}</div>}
        <Button type="link" onClick={onShifts}>Открыть график работы</Button>
      </ProfileSection>
    </div>
  </Drawer>
}

export function TrainerCatalog({ selected, setSelected, staff, total, day, canReadSchedule, canEditStaff, onEdit, onShifts }: {
  selected?: Staff; setSelected: (person?: Staff) => void
  staff: Staff[]; total: number; day: string; canReadSchedule: boolean; canEditStaff: (person: Staff) => boolean; onEdit: (person: Staff) => void; onShifts: () => void
}) {
  const [lessons, setLessons] = useState<Lesson[]>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    if (!canReadSchedule) return
    const controller = new AbortController()
    const start = DateTime.fromISO(day, { zone }).startOf('day')
    void httpClient.get<Lesson[]>(`${API_URL}/lessons`, { params: { from: start.toISO(), to: start.plus({ days: 1 }).toISO() }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setLessons(data) })
      .catch(cause => { if (!controller.signal.aborted) setError(toHttpError(cause).message) })
    return () => controller.abort()
  }, [day, canReadSchedule])
  const rowsFor = (person: Staff) => canReadSchedule && person.user?.trainerId && lessons ? lessons.filter(row => row.trainer?.id === person.user?.trainerId) : undefined
  return <>
    <div className="trainer-catalog-summary"><span className="club-icon-label"><ClubIcon name="trainer" width={26} height={26} />Тренеров по фильтру</span><strong>{total}</strong><Typography.Text type="secondary">{DateTime.fromISO(day, { zone }).toFormat('dd.MM.yyyy')}</Typography.Text></div>
    {error && canReadSchedule && <Alert showIcon type="error" message="Не удалось загрузить занятия" description={error} />}
    <div className="trainer-catalog-grid">{staff.map(person => {
      const events = rowsFor(person)?.filter(row => row.status === 'SCHEDULED' || row.status === 'COMPLETED')
      return <Card className="trainer-catalog-card" key={person.id}>
        <div className="trainer-card-identity"><TrainerAvatar person={person} size={64} /><div><Button type="link" className="trainer-name" onClick={() => setSelected(person)}>{person.fullName}</Button><Typography.Text type="secondary">{directions(person).join(' · ') || 'Направления не указаны'}</Typography.Text></div><StaffStatus person={person} /></div>
        <div className="trainer-card-facts"><div><span className="club-icon-label"><ClubIcon name="riding" />Занятия сегодня</span><strong>{canReadSchedule && events ? `${events.length} · ${events.reduce((sum, row) => sum + duration(row), 0)} мин` : '—'}</strong></div><div><span>Контакты</span><strong>{person.phone || 'Не указаны'}</strong></div></div>
        <div className="trainer-card-foot"><div><Typography.Text type="secondary">Первое занятие</Typography.Text><strong>{canReadSchedule && events?.[0] ? `${time(events[0].startTime)} · ${events[0].service.title || events[0].service.name}` : canReadSchedule && events ? 'Не запланировано' : '—'}</strong></div><Button type="link" onClick={() => setSelected(person)} aria-label={`Открыть профиль: ${person.fullName}`}>Открыть профиль →</Button></div>
      </Card>
    })}</div>
    {selected && <TrainerProfile key={selected.id} person={selected} day={day} lessons={rowsFor(selected)} lessonError={error} lessonLoading={!lessons && !error} scheduleAllowed={canReadSchedule} onClose={() => setSelected(undefined)} onEdit={canEditStaff(selected) ? () => { setSelected(undefined); onEdit(selected) } : undefined} onShifts={() => { setSelected(undefined); onShifts() }} />}
  </>
}
