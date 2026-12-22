import { useState } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Field as FieldFrame } from '@astryxdesign/core/Field'
import { FileInput } from '@astryxdesign/core/FileInput'
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout'
import { Selector } from '@astryxdesign/core/Selector'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Download } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Building, Kind, MapObject, Point } from '../model'
import { typeName } from '../viewer/catalog'
import { nameOf } from './changes'
import { Note, Num, Pair } from './Fields'
import { exportJSON, instances, makeTemplate, presets, readLibrary, resizeTemplate } from './library'

function Window({
  title,
  close,
  footer,
  children,
}: {
  title: string
  close: () => void
  footer?: ReactNode
  children: ReactNode
}) {
  return (
    <Dialog isOpen onOpenChange={(open) => !open && close()} width={460}>
      <Layout
        header={<DialogHeader title={title} onOpenChange={close} />}
        content={
          <LayoutContent>
            <VStack gap={4}>{children}</VStack>
          </LayoutContent>
        }
        footer={
          footer && (
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                {footer}
              </HStack>
            </LayoutFooter>
          )
        }
      />
    </Dialog>
  )
}
interface Props {
  b: Building
  close: () => void
  apply: (next: Building) => void
}

export function NewTemplate({ close, save }: { close: () => void; save: (name: string) => void }) {
  const [name, setName] = useState('')
  const done = () => {
    if (name.trim()) save(name.trim())
  }
  return (
    <Window
      title="Новый шаблон"
      close={close}
      footer={
        <>
          <Button label="Отмена" variant="ghost" onClick={close} />
          <Button label="Сохранить" variant="primary" isDisabled={!name.trim()} onClick={done} />
        </>
      }
    >
      <TextInput
        label="Название"
        placeholder="Например, ряд парт"
        value={name}
        onChange={setName}
        onEnter={done}
        width="100%"
        hasAutoFocus
      />
      <Note>Номера и привязки мест в шаблон не попадут</Note>
    </Window>
  )
}

export function TemplateSize({ b, close, apply, id }: Props & { id: string }) {
  const template = b.templates![id]
  const [part, setPart] = useState(template.objects[0].id)
  const o = template.objects.find((v) => v.id === part)!
  const [size, setSize] = useState({ w: o.w ?? 0.6, h: o.h ?? 0.6 })
  const affected = instances(b, id, part)
  const total = b.objects.filter((v) => v.props?.templateId === id && v.props.templateKey === part).length
  return (
    <Window
      title={`Размеры: ${template.name}`}
      close={close}
      footer={
        <>
          <Button label="Отмена" variant="ghost" onClick={close} />
          <Button
            label="Применить"
            variant="primary"
            onClick={() => {
              apply(resizeTemplate(b, id, size.w, size.h, part))
              close()
            }}
          />
        </>
      }
    >
      {template.objects.length > 1 && (
        <Selector
          label="Что изменить"
          width="100%"
          value={part}
          options={template.objects.map((v, i) => ({
            value: v.id,
            label: `${i + 1}. ${typeName(b, v.kind)}`,
          }))}
          onChange={(next) => {
            const v = template.objects.find((v) => v.id === next)!
            setPart(next)
            setSize({ w: v.w ?? 0.6, h: v.h ?? 0.6 })
          }}
        />
      )}
      <Pair>
        <Num label="Ширина, м" value={size.w} min={0.01} save={(w) => setSize({ ...size, w })} />
        <Num label="Глубина, м" value={size.h} min={0.01} save={(h) => setSize({ ...size, h })} />
      </Pair>
      <VStack gap={1}>
        <Text>
          Изменится на плане: {affected.length} из {total}
        </Text>
        {affected.length > 0 && affected.length <= 12 && (
          <Note>{affected.map((v) => nameOf(b, v)).join(', ')}</Note>
        )}
        {affected.length < total && <Note>Закреплённые и поправленные вручную останутся как есть</Note>}
      </VStack>
    </Window>
  )
}

export function Transfer({
  b,
  close,
  apply,
  items,
  level,
  centre,
}: Props & { items: MapObject[]; level: number; centre: () => Point }) {
  const [error, setError] = useState('')
  const [isReading, setReading] = useState(false)
  const all = Object.values(b.templates ?? {})
  async function read(file: File) {
    setReading(true)
    try {
      if (file.size > 2_000_000) throw new Error('Файл больше 2 МБ')
      apply(readLibrary(await file.text(), b, level, centre()))
      close()
    } catch (e) {
      setError(e instanceof SyntaxError ? 'Это не файл с расстановкой' : (e as Error).message)
    } finally {
      setReading(false)
    }
  }
  return (
    <Window title="Импорт и экспорт" close={close}>
      <FileInput
        label="Загрузить файл"
        description="Мебель встанет в середину экрана, шаблоны попадут в список"
        placeholder="Файл JSON с расстановкой или шаблонами"
        mode="dropzone"
        width="100%"
        accept=".json"
        value={null}
        isLoading={isReading}
        status={error ? { type: 'error', message: error } : undefined}
        onChange={(file) => {
          if (file instanceof File) void read(file)
        }}
      />
      <VStack gap={2}>
        <Text weight="medium">Скачать</Text>
        <Button
          label={items.length ? `Выбранное: ${items.length}` : 'Сначала выберите мебель на плане'}
          icon={<Download size={16} />}
          width="100%"
          isDisabled={!items.length}
          onClick={() =>
            exportJSON({ format: 'studio/layout-1', objects: makeTemplate('', items).objects }, 'layout')
          }
        />
        <Button
          label={all.length ? `Все шаблоны: ${all.length}` : 'Шаблонов пока нет'}
          icon={<Download size={16} />}
          width="100%"
          isDisabled={!all.length}
          onClick={() => exportJSON({ format: 'studio/templates-1', templates: all }, 'templates')}
        />
        <Note>В файле не будет номеров мест, привязок к броням и исходных ID</Note>
      </VStack>
    </Window>
  )
}

const ICONS = {
  plug: 'Розетка',
  coffee: 'Кафе',
  book: 'Книга',
  droplet: 'Вода',
  wifi: 'Wi-Fi',
  printer: 'Принтер',
  cross: 'Помощь',
  door: 'Дверь',
  star: 'Звезда',
  info: 'Информация',
  lift: 'Лифт',
  stairs: 'Ступени',
}
const OWN = ['visibleFrom', 'visibleUntil', 'connects', 'aliases', 'side']
const split = (s: string) =>
  s
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
interface Form {
  id: string
  name: string
  icon: string
  color: string
  aliases: string
  fields: string
}
const formOf = (id: string, kind?: Kind): Form => ({
  id,
  name: kind?.name ?? '',
  icon: kind?.icon || 'info',
  color: kind?.color || '#436bd9',
  aliases: kind?.aliases?.join(', ') ?? '',
  fields: kind?.fields?.join(', ') ?? '',
})
/** Kinds of equipment of this building. Only an administrator may change them. */
export function Types({ b, close, apply }: Props) {
  const [key, setKey] = useState<string | null>(null)
  const [form, setForm] = useState(formOf(''))
  const [error, setError] = useState('')
  const set = (next: Partial<Form>) => {
    setForm({ ...form, ...next })
    setError('')
  }
  function save() {
    const id = key ?? form.id.trim()
    const fields = split(form.fields)
    const names = fields.map((f) => f.split(':')[0])
    if (!/^[a-z][a-z0-9_]{0,40}$/.test(id))
      return setError('Код: латинские буквы в нижнем регистре, цифры и подчёркивание, первой идёт буква')
    if (!key && (Object.hasOwn(b.types, id) || Object.hasOwn(presets, id)))
      return setError('Такой код уже есть')
    if (!form.name.trim()) return setError('Дайте типу название')
    if (
      new Set(names).size !== names.length ||
      fields.some((f) => !/^[\p{L}\p{N} _-]+(?::(?:boolean|string|number))?$/u.test(f)) ||
      names.some((n) => n in {} || n.startsWith('template') || OWN.includes(n))
    )
      return setError('Проверьте поля: имена не повторяются, после двоеточия number, boolean или string')
    const kind: Kind = {
      name: form.name.trim(),
      icon: form.icon,
      color: form.color,
      aliases: split(form.aliases),
      fields,
    }
    apply({ ...b, types: { ...b.types, [id]: kind } })
    close()
  }
  return (
    <Window
      title="Типы оснащения"
      close={close}
      footer={
        <>
          <Button label="Отмена" variant="ghost" onClick={close} />
          <Button label={key ? 'Сохранить' : 'Создать'} variant="primary" onClick={save} />
        </>
      }
    >
      <Selector
        label="Тип"
        width="100%"
        hasClear
        placeholder="Новый тип"
        value={key}
        options={Object.entries(b.types).map(([value, t]) => ({ value, label: t.name }))}
        onChange={(next) => {
          setKey(next)
          setForm(formOf(next ?? '', next ? b.types[next] : undefined))
          setError('')
        }}
      />
      <Pair>
        <TextInput label="Название" value={form.name} onChange={(name) => set({ name })} width="100%" />
        <TextInput
          label="Код"
          placeholder="projector"
          value={form.id}
          isDisabled={!!key}
          onChange={(id) => set({ id })}
          width="100%"
        />
        <Selector
          label="Знак"
          width="100%"
          value={form.icon}
          options={Object.entries(ICONS).map(([value, label]) => ({ value, label }))}
          onChange={(icon) => set({ icon })}
        />
        <FieldFrame label="Цвет" inputID="type-color">
          <input
            id="type-color"
            className="editor-color"
            type="color"
            value={form.color}
            onChange={(e) => set({ color: e.target.value })}
          />
        </FieldFrame>
      </Pair>
      <TextInput
        label="Синонимы для поиска"
        placeholder="Через запятую"
        value={form.aliases}
        onChange={(aliases) => set({ aliases })}
        width="100%"
      />
      <TextInput
        label="Свойства"
        description="Через запятую. После двоеточия можно указать number или boolean"
        placeholder="Модель, Цена:number"
        value={form.fields}
        onChange={(fields) => set({ fields })}
        width="100%"
      />
      {error && (
        <Text className="editor-error" role="alert">
          {error}
        </Text>
      )}
    </Window>
  )
}

const KEYS = [
  ['V, H', 'выбирать или двигать план'],
  ['Shift + клик, Shift + рамка', 'выбрать несколько'],
  ['Alt + перетащить', 'скопировать'],
  ['Cmd или Ctrl + перетащить', 'двигать без прилипания'],
  ['Стрелки', 'сдвинуть на 10 см, с Shift на метр'],
  ['R', 'повернуть, у двери сменить сторону'],
  ['Cmd или Ctrl + D', 'дублировать, ещё раз продолжит ряд'],
  ['Delete', 'удалить'],
  ['Cmd или Ctrl + Z', 'отменить, с Shift повторить'],
  ['Cmd или Ctrl + S', 'сохранить сейчас'],
  ['Esc', 'снять выбор или закончить'],
]
export const Keys = ({ close }: { close: () => void }) => (
  <Window title="Горячие клавиши" close={close}>
    <dl className="editor-keys">
      {KEYS.map(([key, text]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  </Window>
)
