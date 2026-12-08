import { useRef, useState } from 'react'
import { useCustom } from '@refinedev/core'
import { getMediaUrl } from '../../apiUrl'
import { API_URL, httpClient, toHttpError } from '../../httpClient'

type ClubBranding = { logoUrl: string | null }
const brandingUrl = `${API_URL}/settings/club-branding`
export const clubLogoTypes = ['image/jpeg', 'image/png', 'image/webp']

export function useClubBranding({ enabled = true, manage = false }: { enabled?: boolean; manage?: boolean } = {}) {
  const { query } = useCustom<ClubBranding>({ url: manage ? `${brandingUrl}/manage` : brandingUrl,
    method: 'get', errorNotification: false, queryOptions: { queryKey: ['club-branding'], enabled, retry: false } })
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(file: File | null) {
    if (lock.current) return
    setError('')
    if (file && (!clubLogoTypes.includes(file.type) || !file.size || file.size > 5 * 1024 * 1024)) {
      setError('Выберите непустое изображение JPG, PNG или WebP размером до 5 МБ.')
      return
    }
    lock.current = true
    setBusy(true)
    try {
      let logoUrl: string | null = null
      if (file) {
        const body = new FormData()
        body.append('file', file)
        const { data } = await httpClient.post<{ url: string }>(`${API_URL}/upload/image`, body)
        logoUrl = data.url
      }
      await httpClient.patch<ClubBranding>(brandingUrl, { logoUrl })
      await query.refetch({ throwOnError: true })
    } catch (failure) {
      setError(toHttpError(failure).message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return { query, url: getMediaUrl(query.data?.data.logoUrl), busy, error, save }
}
