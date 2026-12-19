import { useId, type ReactNode } from 'react'
import { Typography } from 'antd'
import { ClubIcon, type ClubIconName } from '../../components/ClubIcon'

export function ProfileHeader({ title, name, badges, actions, avatar }: {
  title: string; name: string; badges?: ReactNode; actions?: ReactNode; avatar?: ReactNode
}) {
  return <div className="profile-header" role="group" aria-label={title}>
    <div className="profile-header__identity">
      {avatar && <div className="profile-header__avatar">{avatar}</div>}
      <div className="profile-header__text"><Typography.Text type="secondary" className="profile-header__eyebrow">{title}</Typography.Text>
      <div className="profile-header__name"><h2>{name}</h2><div className="profile-header__badges">{badges}</div></div></div>
    </div>
    <div className="profile-header__actions">{actions}</div>
  </div>
}

export function ProfileSection({ title, children, icon }: { title: string; children: ReactNode; icon?: ClubIconName }) {
  const id = useId()
  return <section className="profile-section" aria-labelledby={id}>
    <h3 id={id}>{icon && <ClubIcon name={icon} width={20} height={20} />}{title}</h3>{children}
  </section>
}

export function ProfileFields({ items }: { items: Array<{ label: string; value: ReactNode }> }) {
  return <dl className="profile-fields">{items.map(item => <div className="profile-fields__item" key={item.label}>
    <dt><Typography.Text type="secondary">{item.label}</Typography.Text></dt><dd>{item.value ?? '—'}</dd>
  </div>)}</dl>
}

