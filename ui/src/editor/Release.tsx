import { useMemo, useState } from 'react'
import { AlertDialog } from '@astryxdesign/core/AlertDialog'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout'
import { List, ListItem } from '@astryxdesign/core/List'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { CircleAlert, Ellipsis, RotateCcw, TriangleAlert, Undo2 } from 'lucide-react'
import type { Work } from '../api'
import type { Building } from '../model'
import { advise, nameOf, readReport, type Change, type Target } from './changes'
import { Note } from './Fields'

const SHOWN = 100
/** What the publication will change, in words, with everything the server has against it. */
export function Publish({
  work,
  building,
  changes,
  canPublish,
  isWaiting,
  close,
  go,
  revert,
  release,
}: {
  work: Work
  building: Building
  changes: Change[]
  /** Otherwise the draft goes to a moderator. */
  canPublish: boolean
  /** The last edit is still being saved, the report is about the one before. */
  isWaiting: boolean
  close: () => void
  go: (at: Target) => void
  revert: (change: Change) => void
  release: (note: string) => void
}) {
  const [note, setNote] = useState('')
  const problems = useMemo(
    () => [
      ...readReport(building, work.report?.errors ?? [], true),
      ...advise(work.current, building),
      ...readReport(building, work.report?.warnings ?? [], false),
    ],
    [building, work]
  )
  const isBlocked = problems.some((p) => p.isBlocking)
  // The server counts bytes, a Russian letter takes two.
  const isLong = new TextEncoder().encode(note).length > 500
  return (
    <Dialog isOpen onOpenChange={(open) => !open && close()} width={560}>
      <Layout
        header={
          <DialogHeader
            title="Что изменится"
            subtitle="Нажмите на строку, чтобы посмотреть на плане"
            onOpenChange={close}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              {problems.length > 0 && (
                <List aria-label="Проверьте перед публикацией">
                  {problems.slice(0, SHOWN).map((p) => (
                    <ListItem
                      key={p.id}
                      startContent={
                        p.isBlocking ? (
                          <CircleAlert size={18} className="editor-error" />
                        ) : (
                          <TriangleAlert size={18} className="editor-warning" />
                        )
                      }
                      label={<span className="editor-lines">{p.text}</span>}
                      description={p.isBlocking ? 'Нужно исправить' : undefined}
                      onClick={p.at ? () => go(p.at!) : undefined}
                    />
                  ))}
                </List>
              )}
              {problems.length > SHOWN && <Note>И ещё {problems.length - SHOWN}</Note>}
              {changes.length ? (
                <List hasDividers aria-label="Изменения">
                  {changes.slice(0, SHOWN).map((c) => (
                    <ListItem
                      key={c.id}
                      label={<span className="editor-lines">{c.text}</span>}
                      description={c.place || undefined}
                      onClick={c.at ? () => go(c.at!) : undefined}
                      endContent={
                        <IconButton
                          label={`Убрать из черновика: ${c.text}`}
                          tooltip="Убрать из черновика"
                          variant="ghost"
                          size="sm"
                          icon={<Undo2 size={16} />}
                          onClick={(e) => {
                            e.stopPropagation()
                            revert(c)
                          }}
                        />
                      }
                    />
                  ))}
                </List>
              ) : (
                <Text color="secondary">Отличий от опубликованного плана нет</Text>
              )}
              {changes.length > SHOWN && <Note>И ещё {changes.length - SHOWN}</Note>}
              {canPublish && changes.length > 0 && (
                <TextInput
                  label="Комментарий к версии"
                  placeholder="Например, новые столы в 1302"
                  width="100%"
                  value={note}
                  onChange={setNote}
                  status={isLong ? { type: 'error', message: 'Слишком длинно' } : undefined}
                />
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} hAlign="end">
              <Button label="Отмена" variant="ghost" onClick={close} />
              <Button
                label={canPublish ? 'Опубликовать' : 'Отправить на проверку'}
                variant="primary"
                isLoading={isWaiting}
                isDisabled={isWaiting || (canPublish && isBlocked) || isLong || !changes.length}
                onClick={() => release(note)}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  )
}

const moment = (at: string) =>
  new Date(at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

/** Published versions, drafts sent for a review, and the end of the own draft. */
export function Versions({
  work,
  canPublish,
  isBusy,
  close,
  act,
}: {
  work: Work
  canPublish: boolean
  isBusy: boolean
  close: () => void
  act: (action: 'take' | 'discard' | 'rollback' | 'revert', to?: number, request?: string) => void
}) {
  const [question, ask] = useState<{ title: string; text: string; label: string; run: () => void }>()
  const hasDraft = work.draft.version > 0
  const isLocked = isBusy || hasDraft
  return (
    <>
      <Dialog isOpen onOpenChange={(open) => !open && close()} width={500}>
        <Layout
          header={<DialogHeader title="Версии плана" onOpenChange={close} />}
          content={
            <LayoutContent>
              <VStack gap={4}>
                {!!work.reviews?.length && (
                  <List header="Ждут проверки" hasDividers>
                    {work.reviews.map((id) => (
                      <ListItem
                        key={id}
                        label={`Черновик ${id.slice(0, 6)}`}
                        endContent={
                          <Button
                            label="Взять"
                            size="sm"
                            isDisabled={isLocked}
                            onClick={() => act('take', 0, id)}
                          />
                        }
                      />
                    ))}
                  </List>
                )}
                {hasDraft && (
                  <VStack gap={2}>
                    <Note>
                      Пока у вас есть черновик, нельзя вернуть другую версию или взять чужой на проверку
                    </Note>
                    <Button
                      label="Удалить черновик"
                      width="100%"
                      isDisabled={isBusy}
                      onClick={() =>
                        ask({
                          title: 'Удалить черновик?',
                          text: 'Все неопубликованные правки пропадут, вернуть их нельзя.',
                          label: 'Удалить',
                          run: () => act('discard'),
                        })
                      }
                    />
                  </VStack>
                )}
                <List hasDividers aria-label="Опубликованные версии">
                  {work.history.map((h, i) => {
                    const items = [
                      ...(i > 0
                        ? [
                            {
                              label: 'Вернуть эту версию',
                              icon: <RotateCcw size={16} />,
                              onClick: () =>
                                ask({
                                  title: `Вернуть версию ${h.number}?`,
                                  text: 'План станет таким, каким был в ней. Студенты сразу увидят его как новую версию.',
                                  label: 'Вернуть',
                                  run: () => act('rollback', h.number),
                                }),
                            },
                          ]
                        : []),
                      ...(i < work.history.length - 1
                        ? [
                            {
                              label: 'Отменить только её правки',
                              icon: <Undo2 size={16} />,
                              onClick: () =>
                                ask({
                                  title: `Отменить правки версии ${h.number}?`,
                                  text: 'Остальные изменения сохранятся. Студенты сразу увидят новую версию.',
                                  label: 'Отменить правки',
                                  run: () => act('revert', h.number),
                                }),
                            },
                          ]
                        : []),
                    ]
                    return (
                      <ListItem
                        key={h.number}
                        label={`Версия ${h.number}`}
                        description={`${moment(h.when)} · ${h.note}`}
                        endContent={
                          <HStack gap={2} vAlign="center">
                            {i === 0 && <Badge label="Сейчас" />}
                            {canPublish && items.length > 0 && (
                              <DropdownMenu
                                alignment="end"
                                hasChevron={false}
                                button={{
                                  isDisabled: isLocked,
                                  label: `Действия с версией ${h.number}`,
                                  variant: 'ghost',
                                  size: 'sm',
                                  isIconOnly: true,
                                  icon: <Ellipsis size={16} />,
                                }}
                                items={items}
                              />
                            )}
                          </HStack>
                        }
                      />
                    )
                  })}
                </List>
              </VStack>
            </LayoutContent>
          }
        />
      </Dialog>
      <AlertDialog
        isOpen={!!question}
        onOpenChange={(open) => !open && ask(undefined)}
        title={question?.title ?? ''}
        description={question?.text ?? ''}
        actionLabel={question?.label ?? ''}
        onAction={() => {
          question?.run()
          ask(undefined)
        }}
      />
    </>
  )
}

const FIELDS: Record<string, string> = {
  name: 'название',
  isu: 'код ИСУ',
  source: 'код источника',
  w: 'ширина',
  h: 'глубина',
  angle: 'угол',
  room: 'комната',
  anchor: 'опора',
  geometry: 'положение и контур',
  added: 'новый объект',
  identity: 'разделён или объединён',
  deletedLocally: 'удалён у вас',
  'props.title': 'полное название',
  'props.subclass': 'назначение',
}
const short = (value: unknown) =>
  value === undefined || value === null
    ? 'нет'
    : (typeof value === 'string' ? value : JSON.stringify(value)).slice(0, 320)
/** Where the source of the plan now says something else than the edited plan. */
export function Conflicts({
  work,
  building,
  close,
  go,
}: {
  work: Work
  building: Building
  close: () => void
  go: (at: Target) => void
}) {
  const objects = new Map(building.objects.map((o) => [o.id, o]))
  return (
    <Dialog isOpen onOpenChange={(open) => !open && close()} width={560}>
      <Layout
        header={
          <DialogHeader
            title="Обновления источника"
            subtitle="На плане остались ваши значения. Сверьте их и поправьте в черновике, если источник прав"
            onOpenChange={close}
          />
        }
        content={
          <LayoutContent>
            <List hasDividers aria-label="Расхождения">
              {work.conflicts?.map((c, i) => {
                const o = objects.get(c.id)
                return (
                  <ListItem
                    key={i}
                    label={`${o ? nameOf(building, o) : c.id}: ${FIELDS[c.field] ?? c.field}`}
                    description={
                      <span className="editor-code">
                        На плане: {short(c.local)}
                        <br />В источнике: {short(c.incoming)}
                      </span>
                    }
                    onClick={o ? () => go(o) : undefined}
                  />
                )
              })}
            </List>
          </LayoutContent>
        }
      />
    </Dialog>
  )
}
