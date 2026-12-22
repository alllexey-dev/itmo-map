import { useState, type ReactNode } from 'react'
import { Collapsible } from '@astryxdesign/core/Collapsible'
import { DateTimeInput, type ISODateTimeString } from '@astryxdesign/core/DateTimeInput'
import { Heading } from '@astryxdesign/core/Heading'
import { IconButton } from '@astryxdesign/core/IconButton'
import { NumberInput } from '@astryxdesign/core/NumberInput'
import { Selector } from '@astryxdesign/core/Selector'
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Typeahead } from '@astryxdesign/core/Typeahead'
import { X } from 'lucide-react'

/** A field that saves on Enter or when it loses focus: one edit is one step of the history. */
export function Field({
  label,
  value,
  save,
  placeholder,
  description,
  isLabelHidden,
  taken,
  rows,
}: {
  label: string
  value: string
  save: (value: string) => void
  placeholder?: string
  description?: string
  isLabelHidden?: boolean
  /** Warns about a value that will not pass the check. */
  taken?: (value: string) => string | undefined
  rows?: number
}) {
  const [text, setText] = useState(value)
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setText(value)
  }
  const error = taken?.(text.trim())
  const done = () => {
    if (text.trim() !== value) save(text.trim())
  }
  if (rows)
    return (
      <TextArea
        label={label}
        rows={rows}
        placeholder={placeholder}
        value={text}
        onChange={setText}
        onBlur={done}
      />
    )
  return (
    <TextInput
      label={label}
      isLabelHidden={isLabelHidden}
      description={description}
      placeholder={placeholder}
      value={text}
      onChange={setText}
      onBlur={done}
      onEnter={done}
      autoComplete="off"
      width="100%"
      status={error ? { type: 'warning', message: error } : undefined}
    />
  )
}

/** A length in metres or another number of the plan. */
export function Num({
  label,
  value,
  save,
  min = -1e5,
  max = 1e5,
  step = 0.05,
  digits = 3,
}: {
  label: string
  value: number
  save: (value: number) => void
  min?: number
  max?: number
  step?: number
  digits?: number
}) {
  const shown = +value.toFixed(digits)
  return (
    <NumberInput
      label={label}
      width="100%"
      value={shown}
      min={min}
      max={max}
      step={step}
      isIntegerOnly={step === 1 && digits === 0}
      onChange={(v) => {
        if (v !== shown) save(v)
      }}
    />
  )
}

/** A moment in the local time of the editor; the plan keeps it in UTC. */
export function When({
  label,
  value,
  save,
}: {
  label: string
  value?: string
  save: (value: string) => void
}) {
  const date = value ? new Date(value) : undefined
  const local =
    date && Number.isFinite(date.getTime())
      ? new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
      : undefined
  return (
    <DateTimeInput
      label={label}
      width="100%"
      hasClear
      value={local as ISODateTimeString | undefined}
      onChange={(v) => save(v ? new Date(v).toISOString() : '')}
      status={value && !local ? { type: 'warning', message: 'Дата не читается: ' + value } : undefined}
    />
  )
}

/** One of many objects or route points. A long list is searched instead of being drawn. */
export function Pick<T extends { id: string }>({
  label,
  items,
  value,
  empty,
  describe,
  save,
}: {
  label: string
  items: T[]
  value?: string
  empty: string
  describe: (item: T) => string
  save: (id: string | undefined) => void
}) {
  if (items.length <= 40)
    return (
      <Selector
        label={label}
        width="100%"
        hasClear
        hasSearch={items.length > 8}
        placeholder={empty}
        value={items.some((o) => o.id === value) ? value! : null}
        options={items.map((o) => ({ value: o.id, label: describe(o) }))}
        onChange={(v) => save(v ?? undefined)}
      />
    )
  const item = (o: T) => ({ id: o.id, label: describe(o) })
  const current = items.find((o) => o.id === value)
  return (
    <Typeahead
      label={label}
      width="100%"
      placeholder={empty}
      hasEntriesOnFocus
      maxMenuItems={50}
      debounceMs={0}
      emptySearchText="Ничего не нашлось"
      value={current ? item(current) : null}
      searchSource={{
        search: (text) => {
          const q = text.trim().toLowerCase()
          const found = []
          for (const o of items) {
            const entry = item(o)
            if ((entry.label + ' ' + o.id).toLowerCase().includes(q)) found.push(entry)
            if (found.length === 50) break
          }
          return found
        },
        bootstrap: () => items.slice(0, 50).map(item),
      }}
      onChange={(v) => save(v?.id)}
    />
  )
}

/** Rare settings: nothing is computed for them until they are opened. */
export function More({ title, children }: { title: string; children: () => ReactNode }) {
  const [isOpen, setOpen] = useState(false)
  return (
    <Collapsible trigger={<Text weight="medium">{title}</Text>} isOpen={isOpen} onOpenChange={setOpen}>
      {isOpen && (
        <VStack gap={3} paddingBlock={2}>
          {children()}
        </VStack>
      )}
    </Collapsible>
  )
}

export function Frame({
  title,
  hint,
  close,
  children,
}: {
  title: string
  hint?: string
  close: () => void
  children: ReactNode
}) {
  return (
    <aside className="editor-inspector" aria-label="Свойства">
      <VStack gap={4} padding={4}>
        <HStack gap={2} vAlign="start">
          <StackItem size="fill">
            <VStack gap={0.5}>
              <Heading level={2}>{title}</Heading>
              {hint && (
                <Text type="supporting" color="secondary">
                  {hint}
                </Text>
              )}
            </VStack>
          </StackItem>
          <IconButton label="Закрыть" variant="ghost" size="sm" icon={<X size={16} />} onClick={close} />
        </HStack>
        {children}
      </VStack>
    </aside>
  )
}

export const Pair = ({ children }: { children: ReactNode }) => <div className="editor-pair">{children}</div>
export const Note = ({ children }: { children: ReactNode }) => (
  <Text type="supporting" color="secondary">
    {children}
  </Text>
)
