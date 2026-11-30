import { useEffect } from 'react'
import { App } from 'antd'
import { subscribeApiFailures } from '../apiFeedback'

export function ApiNotifications() {
  const { message } = App.useApp()
  useEffect(() => subscribeApiFailures(failure => {
    void message.open({ type: 'error', content: failure.message, key: `api:${failure.message}`, duration: 6 })
  }), [message])
  return null
}

