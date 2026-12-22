import { useEffect } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { Center } from '@astryxdesign/core/Center'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { useMediaQuery } from '@astryxdesign/core/hooks'
import { Text } from '@astryxdesign/core/Text'
import { AccountMenu } from '@itmo-widgets/frame'
import { Monitor } from 'lucide-react'
import { at, MAP } from '../base'
import type { PageProps } from '../main'
import { Failed, Loading } from '../States'
import { Editor } from './Editor'
import { useWork } from './useWork'

export default function EditorPage({
  actor,
  entry,
  catalog,
  account,
  initialId,
}: PageProps & { initialId?: string }) {
  const isSmall = useMediaQuery('(max-width: 899px)')
  const draft = useWork(entry.id)
  const { work, building } = draft
  useEffect(() => {
    document.title = entry.name + ' · Редактор карты'
  }, [entry])
  const query = '?building=' + encodeURIComponent(entry.id)
  // A narrowed window keeps the unsaved work: only the picture is replaced.
  if (isSmall)
    return (
      <Center minHeight="100dvh">
        <EmptyState
          icon={<Monitor size={32} />}
          title="Редактор открывается на компьютере"
          description="Здесь можно посмотреть карту"
          headingLevel={1}
          actions={<Button label="К карте" href={at(query)} />}
        />
      </Center>
    )
  if (!work || !building)
    return draft.error ? (
      <Failed message={draft.error} account={account} />
    ) : (
      <Loading label="Открываем план" account={account} />
    )
  return (
    <Editor
      draft={draft}
      work={work}
      building={building}
      isAdmin={actor.role === 'admin'}
      canPublish={actor.role === 'admin' || actor.role === 'moderator'}
      isDemo={actor.demo}
      initialId={initialId}
      mapHref={at(query)}
      title={
        catalog.buildings.length > 1 ? (
          <DropdownMenu
            button={{ label: entry.name, variant: 'ghost', size: 'sm' }}
            items={catalog.buildings.map((b) => ({
              label: b.name,
              href: at('editor?building=' + encodeURIComponent(b.id)),
            }))}
          />
        ) : (
          <Text as="h1" weight="semibold">
            {entry.name}
          </Text>
        )
      }
      account={<AccountMenu withServices={MAP} account={account} />}
    />
  )
}
