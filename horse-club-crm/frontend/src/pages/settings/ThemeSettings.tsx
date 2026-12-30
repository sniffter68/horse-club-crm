import { Alert } from 'antd'
import { ToggleSettingRow } from '../../components/ToggleSettingRow'
import { NewYearPreview } from '../../seasonal/NewYearDecor'

export function ThemeSettings({ enabled, onChange, storageUnavailable }: {
  enabled: boolean
  onChange: (enabled: boolean) => void
  storageUnavailable: boolean
}) {
  return <section className="theme-settings" aria-label="Темы оформления">
    <div className="theme-settings-heading"><h2>Темы оформления</h2><p>Выберите оформление для этого браузера.</p></div>
    <article className="theme-settings-card">
      <div>
        <div className="theme-settings-kicker">СЕЗОННОЕ ОФОРМЛЕНИЕ</div>
        <h3>Новогодняя тема</h3>
        <p>Ёлочка с подарками, праздничная гирлянда, хвойно-зелёные акценты и мягкое мерцание огоньков. Все инструменты CRM остаются на привычных местах.</p>
        <div className="theme-settings-toggle">
          <ToggleSettingRow id="new-year-theme-switch" title="Новогоднее оформление" description={enabled ? 'Включено · применяется сразу' : 'Выключено · обычное оформление'} checked={enabled} onChange={onChange} />
        </div>
        {storageUnavailable && <Alert showIcon type="warning" message="Браузер не разрешил сохранить выбор. Тема действует до перезагрузки." />}
      </div>
      <figure><NewYearPreview /><figcaption>Предпросмотр оформления</figcaption></figure>
    </article>
    <div className="theme-settings-note"><span aria-hidden="true">✦</span> При выключении вернётся обычная тема. Светлый и тёмный режимы остаются доступны. Выбор сохраняется в этом браузере.</div>
  </section>
}
