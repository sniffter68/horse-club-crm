import { useRef, useState, type ReactNode } from 'react'
import { useInvalidate, useOnError } from '@refinedev/core'
import { Alert, App, Button, Empty, Form, Pagination, Space, Spin, type FormInstance } from 'antd'
import { EntryOverlay } from '../../components/EntryOverlay'
import { toHttpError } from '../../httpClient'
export function StableListState({ loading, error, total, page, onPage, refresh, children }: {
  loading: boolean; error?: string; total: number; page: number; onPage: (page: number) => void; refresh: () => void; children: ReactNode
}) {
  return <>
    <Button size="small" disabled={loading} onClick={refresh}>{error ? 'Повторить' : 'Обновить'}</Button>
    {loading ? <div className="stable-loading"><Spin aria-label="Загрузка журнала" /></div>
      : error ? <Alert type="error" showIcon message="Не удалось загрузить журнал" description={error} />
      : !total ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Записей пока нет" /> : <>{children}
        <Pagination current={page} total={total} pageSize={20} showSizeChanger={false} onChange={onPage} simple /></>}
  </>
}
export function StableEntryModal<T extends object>({ title, form, initialValues, submitLabel, submitDisabled, onClose, onSaved, save, children, resources = ['horses', 'clients', 'boarding-contracts'], variant = 'modal', successMessage = 'Запись сохранена' }: {
  title: string; form: FormInstance<T>; submitLabel: string; onClose: () => void; onSaved: () => void;
  save: (values: T) => Promise<unknown>; children: ReactNode
  initialValues?: Record<string, unknown>; variant?: 'modal' | 'drawer'; submitDisabled?: boolean; resources?: string[]; successMessage?: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const lock = useRef(false)
  const { modal, message } = App.useApp()
  const invalidate = useInvalidate()
  const { mutate: onError } = useOnError()
  const close = () => {
    if (lock.current) return
    if (form.isFieldsTouched()) modal.confirm({ title: 'Закрыть без сохранения?', content: 'Введённые данные будут потеряны.',
      okText: 'Закрыть', cancelText: 'Продолжить заполнение', onOk: onClose })
    else onClose()
  }
  const submit = async (values: T) => {
    if (lock.current || submitDisabled) return
    lock.current = true; setBusy(true); setError(undefined)
    try {
      await save(values)
      const refreshed = await Promise.allSettled(resources.map(resource => invalidate({ resource, invalidates: ['resourceAll'] })))
      onSaved(); void message.success(successMessage)
      if (refreshed.some(result => result.status === 'rejected')) void message.warning('Изменения сохранены. Не удалось обновить список — нажмите «Обновить»')
    } catch (cause) {
      const failure = toHttpError(cause); setError(failure.message)
      if (failure.statusCode === 401) onError(failure)
    } finally { lock.current = false; setBusy(false) }
  }
  return <EntryOverlay variant={variant} open title={title} className="stable-entry-modal" width={520} onCancel={close}
    maskClosable={!busy} keyboard={!busy} closable={!busy} footer={<Space wrap>
      <Button onClick={close} disabled={busy}>Закрыть</Button>
      <Button type="primary" aria-label={submitLabel} loading={busy} disabled={submitDisabled || busy} onClick={() => form.submit()}>{submitLabel}</Button>
    </Space>}>
    <Form form={form} initialValues={initialValues} layout="vertical" noValidate disabled={busy} onFinish={submit} scrollToFirstError={{ focus: true }}>{children}</Form>
    {error && <Alert type="error" showIcon message="Запись не сохранена" description={error} />}
  </EntryOverlay>
}
