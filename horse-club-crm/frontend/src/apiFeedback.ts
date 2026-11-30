export type ApiFailureNotice = { message: string; statusCode: number }
type Listener = (failure: ApiFailureNotice) => void
let listener: Listener | undefined
const recent = new Map<string, number>()

export function subscribeApiFailures(next: Listener): () => void {
  listener = next
  return () => { if (listener === next) listener = undefined }
}
export function wasApiFailureNotified(message: string): boolean {
  const timestamp = recent.get(message)
  return timestamp !== undefined && Date.now() - timestamp < 2000
}
export function notifyApiFailure(failure: ApiFailureNotice): void {
  if (!listener || wasApiFailureNotified(failure.message)) return
  const now = Date.now()
  for (const [key, timestamp] of recent) if (now - timestamp >= 2000) recent.delete(key)
  recent.set(failure.message, now)
  listener({ message: failure.message, statusCode: failure.statusCode })
}
