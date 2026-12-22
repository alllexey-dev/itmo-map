import { useEffect, useState } from 'react'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Heading } from '@astryxdesign/core/Heading'
import { Item } from '@astryxdesign/core/Item'
import { Link } from '@astryxdesign/core/Link'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { Text } from '@astryxdesign/core/Text'
import { siteUrl } from '@itmo-widgets/frame'
import { ExternalLink, QrCode as QrIcon } from 'lucide-react'
import { api } from './api'
import { at } from './base'
import { QrCode } from './QrCode'
import './login.css'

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
  const { code, origin } = await api<{ code: string; origin: string }>('api/login', {
    commitment: encode(new Uint8Array(digest)),
  })
  return origin + '/pair#v1.' + code + '.' + encode(key) + '.' + encode(secret)
}

const steps = [
  { title: 'Откройте ITMO.Widgets на телефоне', text: 'Профиль → Устройства → «Подключить устройство»' },
  { title: 'Наведите камеру на QR-код', text: 'Или откройте ссылку, если карта открыта на том же телефоне' },
  { title: 'Подтвердите на телефоне', text: 'Проверьте, что в приложении указана карта кампуса' },
]

export default function Login() {
  const [url, set] = useState('')
  const [isOpened, setOpened] = useState(false)
  const [problem, warn] = useState('')
  const [busy, wait] = useState(false)
  useEffect(() => {
    if (!url) return
    let done = false
    let timer: number
    async function poll() {
      try {
        const { status } = await api<{ status: string }>('api/claim', {})
        if (done) return
        if (status === 'CLAIMED') {
          location.reload()
          return
        }
        setOpened(status === 'OPENED')
        timer = window.setTimeout(poll, 2300)
      } catch {
        if (done) return
        set('')
        setOpened(false)
        warn('Не удалось подтвердить вход. Получите новый код.')
      }
    }
    timer = window.setTimeout(poll, 2300)
    return () => {
      done = true
      clearTimeout(timer)
    }
  }, [url])
  async function begin() {
    warn('')
    wait(true)
    try {
      set(await createLink())
    } catch {
      warn('Вход сейчас недоступен. Проверьте подключение и попробуйте ещё раз.')
    } finally {
      wait(false)
    }
  }
  const status = isOpened ? 'Подтвердите вход в приложении' : 'Ждём, когда приложение отсканирует код'
  return (
    <div className="login">
      <header className="login-top">
        <Link href={siteUrl('/')} isStandalone color="primary" weight="semibold">
          <HStack gap={2} vAlign="center">
            <img src={at('img/icon.webp')} alt="" className="login-logo" />
            ITMO.Widgets
          </HStack>
        </Link>
      </header>
      <main className="login-main">
        <Card padding={0} elevation="med" className="login-card">
          <div className="login-grid">
            <VStack gap={6} padding={8}>
              <VStack gap={2}>
                <Heading level={1}>Карта кампуса</Heading>
                <Text color="secondary">
                  Вход подтверждается в приложении ITMO.Widgets. Карта узнает только, кто вы: расписание и
                  брони ей не видны.
                </Text>
              </VStack>
              <ol className="login-steps">
                {steps.map((step, i) => (
                  <li key={step.title}>
                    <Item
                      as="div"
                      align="start"
                      startContent={
                        <span
                          className="login-step-mark"
                          data-state={isOpened ? (i < 2 ? 'done' : 'current') : i ? 'next' : 'current'}
                        >
                          {i + 1}
                        </span>
                      }
                      label={step.title}
                      description={step.text}
                      descriptionLines={3}
                    />
                  </li>
                ))}
              </ol>
            </VStack>
            <VStack
              as="section"
              aria-label="Вход"
              gap={4}
              padding={8}
              hAlign="center"
              className="login-panel"
            >
              {problem && <Banner status="error" title={problem} />}
              {url ? (
                <>
                  <div className="login-qr" data-stage={isOpened ? 'scanned' : 'waiting'}>
                    <QrCode value={url} label="QR-код для входа" />
                  </div>
                  <HStack gap={2} vAlign="center" role="status">
                    <StatusDot variant="accent" label={status} isPulsing />
                    <Text type="supporting">{status}</Text>
                  </HStack>
                  <Button
                    label="Открыть на этом телефоне"
                    variant="secondary"
                    className="login-link"
                    icon={<ExternalLink size={16} />}
                    href={url}
                  />
                </>
              ) : (
                <Button
                  label={problem ? 'Получить новый код' : 'Войти через ITMO.Widgets'}
                  variant="primary"
                  size="lg"
                  icon={<QrIcon size={16} />}
                  isLoading={busy}
                  onClick={() => void begin()}
                />
              )}
            </VStack>
          </div>
        </Card>
      </main>
    </div>
  )
}
