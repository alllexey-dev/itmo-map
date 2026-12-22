import type { ReactNode } from 'react'
import { AppShell } from '@astryxdesign/core/AppShell'
import { Button } from '@astryxdesign/core/Button'
import { Center } from '@astryxdesign/core/Center'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Spinner } from '@astryxdesign/core/Spinner'
import { Header, type Account } from '@itmo-widgets/frame'
import { CircleAlert, Lock, MapPinOff } from 'lucide-react'
import { at, MAP } from './base'

/** A page of the service while it has no plan to show. */
function Page({ account, children }: { account?: Account; children: ReactNode }) {
  return (
    <AppShell contentPadding={0} variant="section" topNav={<Header current={MAP} account={account} />}>
      <Center minHeight={480}>{children}</Center>
    </AppShell>
  )
}
export const Loading = ({ label, account }: { label: string; account?: Account }) => (
  <Page account={account}>
    <Spinner size="lg" aria-label={label} />
  </Page>
)
export const Failed = ({ message, account }: { message: string; account?: Account }) => (
  <Page account={account}>
    <EmptyState
      icon={<CircleAlert size={32} />}
      title="Не удалось открыть карту"
      description={message}
      headingLevel={1}
      actions={<Button label="Повторить" variant="secondary" onClick={() => location.reload()} />}
    />
  </Page>
)
export const Forbidden = ({ account }: { account?: Account }) => (
  <Page account={account}>
    <EmptyState
      icon={<Lock size={32} />}
      title="Нет доступа"
      description="Редактор открыт только редакторам и модераторам карты"
      headingLevel={1}
      actions={<Button label="К карте" variant="secondary" href={at()} />}
    />
  </Page>
)
export const NoPlan = ({ account, isKnown }: { account?: Account; isKnown: boolean }) => (
  <Page account={account}>
    <EmptyState
      icon={<MapPinOff size={32} />}
      title={isKnown ? 'Такого корпуса нет' : 'Планов пока нет'}
      description={
        isKnown ? 'Проверьте ссылку или откройте карту' : 'Здесь появятся опубликованные планы корпусов'
      }
      headingLevel={1}
      actions={isKnown ? <Button label="К карте" variant="secondary" href={at()} /> : undefined}
    />
  </Page>
)
