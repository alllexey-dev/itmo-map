import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { ArrowUpRight, Map } from 'lucide-react'
import { api } from './api'

function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
}
async function createLink() {
  // Identity-only protocol 2. Neither fragment value is sent to the map server.
  const keys = (await crypto.subtle.generateKey({ name: 'X25519' }, false, ['deriveBits'])) as CryptoKeyPair
  const key = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey))
  const secret = crypto.getRandomValues(new Uint8Array(16))
  const prefix = new TextEncoder().encode('iw-pair-commit-v1')
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array([...prefix, ...key, ...secret]))
  const { code, origin } = await api<{ code: string; origin: string }>('/api/login', {
    commitment: encode(new Uint8Array(digest)),
  })
  return origin + '/pair#v1.' + code + '.' + encode(key) + '.' + encode(secret)
}
export default function Login() {
  const [url, set] = useState(''),
    [msg, show] = useState(''),
    [busy, wait] = useState(false)
  useEffect(() => {
    if (!url) return
    let done = false
    let timer: number
    async function poll() {
      try {
        const { status } = await api<{ status: string }>('/api/claim', {})
        if (done) return
        if (status === 'CLAIMED') {
          location.reload()
          return
        }
        if (status === 'OPENED') show('Подтвердите вход в приложении.')
        timer = window.setTimeout(poll, 2300)
      } catch {
        if (!done) {
          set('')
          show('Не удалось подтвердить вход. Запросите новый код.')
        }
      }
    }
    timer = window.setTimeout(poll, 2300)
    return () => {
      done = true
      clearTimeout(timer)
    }
  }, [url])
  return (
    <main className="portal">
      <article>
        <span className="brand">
          <Map /> ITMO.Widgets
        </span>
        <h1>Карта кампуса</h1>
        <p>
          Подтвердите вход через приложение ITMO.Widgets. Карта запросит только подтверждение личности, без
          доступа к расписанию и броням.
        </p>
        {url ? (
          <>
            <QRCodeSVG value={url} size={188} title="Отсканируйте код в ITMO.Widgets" />
            <a href={url}>
              Открыть на телефоне <ArrowUpRight size={16} />
            </a>
          </>
        ) : (
          <button
            className="cta"
            disabled={busy}
            onClick={async () => {
              show('')
              wait(true)
              try {
                set(await createLink())
              } catch {
                show('Вход недоступен. Проверьте подключение и повторите попытку.')
              } finally {
                wait(false)
              }
            }}
          >
            {busy ? 'Подключение…' : 'Войти через ITMO.Widgets'}
          </button>
        )}
        {msg && <p role="status">{msg}</p>}
      </article>
    </main>
  )
}
