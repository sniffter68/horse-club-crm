import { feedingRows, type MapHorse } from '../stalls/mapTypes'
import type { Passport } from './vet-print-data'

export function ClubStallSign({ horse, logo }: { horse?: Passport['horse'] | MapHorse | null; logo?: string }) {
  const details = [
    { label: 'Кличка', value: horse?.name, className: 'club-stall-sign-name' },
    { label: 'Порода', value: horse && 'breed' in horse ? horse.breed : undefined },
    { label: 'Год рождения', value: horse?.birthYear },
  ]
  const meals = feedingRows(horse?.feedingNotes ?? null).rows.slice(0, 3)
  return <div className="club-stall-sign">
    <div className="club-stall-sign-frame">
      <header className="club-stall-sign-header">
        <div className="club-stall-sign-logo">
          {logo && <img key={logo} src={logo} alt="Логотип клуба" onError={event => { event.currentTarget.hidden = true }} />}
        </div>
        <dl className="club-stall-sign-details">
          {details.map(({ label, value, className }) => <div key={label} className={className}>
            <dt>{label}</dt><dd>{value || '\u00a0'}</dd>
          </div>)}
        </dl>
      </header>
      <h2>Кормление</h2>
      <dl className="club-stall-sign-meals">
        {(['Завтрак', 'Обед', 'Ужин'] as const).map((label, index) => {
          const value = meals[index].value.trim()
          return <div key={label}>
            <dt>{label}</dt>
            <dd className={/^\d+(?:[.,]\d+)?(?:\s*(?:кг|г|л))?$/i.test(value) ? 'club-stall-sign-amount' : undefined}>{value}</dd>
          </div>
        })}
      </dl>
    </div>
  </div>
}
