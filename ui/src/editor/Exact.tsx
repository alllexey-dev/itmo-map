import { useState } from 'react'
import { AlertDialog } from '@astryxdesign/core/AlertDialog'
import { Button } from '@astryxdesign/core/Button'
import type { ISODateString } from '@astryxdesign/core/Calendar'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { DateInput } from '@astryxdesign/core/DateInput'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Selector } from '@astryxdesign/core/Selector'
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { Link, Minus, Plus, Unlink } from 'lucide-react'
import type { Anchor, Booking, Building, MapObject, Point } from '../model'
import { fields } from '../viewer/catalog'
import { nameOf } from './changes'
import { Field, More, Note, Num, Pair, Pick, When } from './Fields'
import { attach, descendants, heading, nearestWall, outline, plus, rotate, structural } from './geometry'
import { edgesOf, type Edit } from './plan'

export const targets = Array.from({ length: 14 }, (_, i) => i + 1)
/** The demo building stands for one real booking category; nothing in it is ever booked. */
export const DEMO_CATEGORY = 1262
export const describeObject = (b: Building) => (o: MapObject) => {
  const name = nameOf(b, o)
  return o.name && name !== o.name && !name.includes(o.name) ? `${name} · ${o.name}` : name
}
export const withProp = (o: MapObject, key: string, value: string): MapObject => {
  const props = { ...o.props, [key]: value }
  if (!value) delete props[key]
  return { ...o, props }
}

interface Props {
  b: Building
  item: MapObject
  commit: (edits: Edit[]) => void
}

/** The seat of My ITMO that this place on the plan books. A person confirms every link. */
export function Binding({ b, item, commit }: Props) {
  const isDemo = b.id === 'demo'
  const { booking } = item
  const [category, setCategory] = useState<number | undefined>(
    booking?.category ?? (isDemo ? DEMO_CATEGORY : undefined)
  )
  const [target, setTarget] = useState<number | undefined>(booking?.target)
  const [isAsking, ask] = useState(false)
  const set = (booking: Booking | undefined) => commit([{ ...item, booking }])
  const number = Number(item.name)
  const twin = b.objects.find((o) => o.id !== item.id && target && o.booking?.target === target)
  const isValid =
    Number.isSafeInteger(category) &&
    category! > 0 &&
    Number.isSafeInteger(target) &&
    target! > 0 &&
    (!isDemo || targets.includes(target!))
  const isDone = booking?.confirmed && booking.category === category && booking.target === target
  const missing = !item.name.trim()
    ? 'Сначала дайте месту номер'
    : !item.room
      ? 'Место стоит вне комнаты'
      : ''
  return (
    <VStack gap={2}>
      <Text weight="medium">Бронь в My ITMO</Text>
      {isDemo ? (
        <Selector
          label="Место в My ITMO"
          isLabelHidden
          width="100%"
          placeholder="Место в My ITMO"
          value={target ? String(target) : undefined}
          options={targets.map((n) => ({ value: String(n), label: `Место ${n}` }))}
          onChange={(v) => setTarget(Number(v))}
        />
      ) : (
        <Pair>
          <Num label="Категория" value={category ?? 0} min={0} step={1} digits={0} save={setCategory} />
          <Num label="ID места" value={target ?? 0} min={0} step={1} digits={0} save={setTarget} />
        </Pair>
      )}
      {isDemo && targets.includes(number) && number !== target && (
        <Button label={`Взять по номеру: ${number}`} size="sm" onClick={() => setTarget(number)} />
      )}
      {twin ? (
        <Note>Уже привязано: {nameOf(b, twin).toLowerCase()}</Note>
      ) : missing ? (
        <Note>{missing}</Note>
      ) : booking && !booking.confirmed ? (
        <Note>
          Привязка к {booking.category} / {booking.target} требует проверки
        </Note>
      ) : null}
      <HStack gap={2}>
        <StackItem size="fill">
          <Button
            label={isDone ? 'Привязано' : 'Привязать'}
            icon={<Link size={16} />}
            width="100%"
            isDisabled={!!isDone || !!twin || !!missing || !isValid}
            onClick={() => ask(true)}
          />
        </StackItem>
        {booking && (
          <IconButton
            label="Отвязать"
            tooltip="Отвязать"
            icon={<Unlink size={16} />}
            onClick={() => {
              set(undefined)
              setTarget(undefined)
            }}
          />
        )}
      </HStack>
      <AlertDialog
        isOpen={isAsking}
        onOpenChange={ask}
        title={`Привязать место ${item.name}?`}
        description={`Студенты, которые выберут его на карте, забронируют ${category} / ${target} в My ITMO.`}
        actionLabel="Привязать"
        actionVariant="primary"
        onAction={() => {
          ask(false)
          set({ category: category!, target: target!, confirmed: true })
        }}
      />
    </VStack>
  )
}

/** Fields that the type of the object asks for. */
export function TypeFields({ b, item, commit }: Props) {
  return fields(b.types[item.kind]).map(({ key, type }) => {
    const value = item.props?.[key] ?? ''
    const save = (v: string) => commit([withProp(item, key, v)])
    return type === 'boolean' ? (
      <Selector
        key={key}
        label={key}
        width="100%"
        hasClear
        placeholder="Не указано"
        value={value || null}
        options={[
          { value: 'true', label: 'Да' },
          { value: 'false', label: 'Нет' },
        ]}
        onChange={(v) => save(v ?? '')}
      />
    ) : (
      <Field
        key={key}
        label={key}
        value={value}
        taken={(v) => (type === 'number' && v && Number.isNaN(Number(v)) ? 'Нужно число' : undefined)}
        save={save}
      />
    )
  })
}

function Contour({ item, commit }: Omit<Props, 'b'>) {
  const points = item.polygon!
  const set = (polygon: Point[]) => commit([{ ...item, polygon }])
  return (
    <VStack gap={2}>
      {points.map((p, i) => (
        <HStack key={i} gap={1} vAlign="end">
          <StackItem size="fill">
            <Pair>
              <Num
                label={`X${i + 1}`}
                value={p.x}
                save={(x) => set(points.map((v, n) => (n === i ? { ...p, x } : v)))}
              />
              <Num
                label={`Y${i + 1}`}
                value={p.y}
                save={(y) => set(points.map((v, n) => (n === i ? { ...p, y } : v)))}
              />
            </Pair>
          </StackItem>
          {item.kind !== 'wall' && (
            <>
              <IconButton
                label={`Добавить угол после ${i + 1}`}
                variant="ghost"
                size="sm"
                icon={<Plus size={14} />}
                onClick={() => {
                  const next = points[(i + 1) % points.length]
                  set(points.toSpliced(i + 1, 0, { x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 }))
                }}
              />
              <IconButton
                label={`Убрать угол ${i + 1}`}
                variant="ghost"
                size="sm"
                icon={<Minus size={14} />}
                isDisabled={points.length <= 3}
                onClick={() => set(points.toSpliced(i, 1))}
              />
            </>
          )}
        </HStack>
      ))}
    </VStack>
  )
}

/** What the object is fixed to and moves with. */
function Support({ b, item, commit }: Props) {
  const [isFar, setFar] = useState(false)
  const block = descendants(b.objects, [item.id])
  const peers = b.objects.filter(
    (o) => o.level === item.level && !block.has(o.id) && (item.kind !== 'door' || o.kind === 'wall')
  )
  const { anchor } = item
  const support = b.objects.find((o) => o.id === anchor?.id)
  const fix = (to: MapObject, kind: Anchor['kind'], vertex = 0) => commit([attach(item, to, kind, vertex)])
  return (
    <VStack gap={3}>
      <Pick
        label="Стоит на"
        items={peers}
        value={support?.id}
        empty="Ничего, стоит сам"
        describe={describeObject(b)}
        save={(id) => {
          const next = peers.find((o) => o.id === id)
          if (next) fix(next, next.kind === 'wall' ? 'wall' : 'parent')
          else commit([{ ...item, anchor: undefined }])
        }}
      />
      {anchor && !support && (
        <>
          <Note>Опоры больше нет на плане</Note>
          <Button label="Отвязать" width="100%" onClick={() => commit([{ ...item, anchor: undefined }])} />
        </>
      )}
      {item.kind === 'door' && !support && (
        <>
          <Button
            label="К ближайшей стене"
            width="100%"
            onClick={() => {
              const next = nearestWall(b.objects, item)
              setFar(!next)
              if (next) commit([next])
            }}
          />
          {isFar && <Note>Рядом нет стены: подвиньте дверь ближе</Note>}
        </>
      )}
      {anchor && support && item.kind !== 'door' && (
        <Selector
          label="Как держится"
          width="100%"
          value={anchor.kind}
          options={[
            { value: 'parent', label: 'Движется вместе' },
            ...(support.kind === 'wall' ? [{ value: 'wall', label: 'Вдоль стены' }] : []),
            { value: 'corner', label: 'В углу' },
          ]}
          onChange={(kind) => fix(support, kind as Anchor['kind'])}
        />
      )}
      {anchor?.kind === 'corner' && support && (
        <Selector
          label="Угол"
          width="100%"
          placeholder="Этого угла больше нет"
          value={anchor.x < 0 ? undefined : String(anchor.x)}
          options={outline(support).map((_, i) => ({ value: String(i), label: String(i + 1) }))}
          onChange={(v) => fix(support, 'corner', Number(v))}
        />
      )}
      {anchor?.kind === 'wall' && support && (
        <Num
          label="От начала стены, м"
          value={anchor.x}
          min={0}
          save={(x) => {
            const [a, z] = outline(support)
            commit([{ ...item, ...plus(a, rotate({ x, y: anchor.y }, heading(a, z))) }])
          }}
        />
      )}
    </VStack>
  )
}

/** Everything about an object in numbers and codes, for the cases the plan itself does not solve. */
export function Exact({ b, item, commit }: Props) {
  const rooms = b.objects.filter((o) => o.kind === 'room' && o.level === item.level)
  const set = (patch: Partial<MapObject>) => {
    const next = { ...item, ...patch }
    if ((patch.w || patch.h) && item.props?.templateId)
      next.props = { ...next.props, templateOverride: 'true' }
    commit([next])
  }
  const prop = (key: string, value: string) => commit([withProp(item, key, value)])
  const isShape = !!item.polygon?.length
  const props = item.props ?? {}
  const connects = (props.connects ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
  /** Moves the outline together with the middle of the object. */
  const move = (d: Point) => set({ ...plus(item, d), polygon: item.polygon?.map((p) => plus(p, d)) })
  return (
    <VStack gap={2}>
      <More title="Точное положение">
        {() => (
          <>
            <Pair>
              <Num label="X, м" value={item.x} save={(x) => move({ x: x - item.x, y: 0 })} />
              <Num label="Y, м" value={item.y} save={(y) => move({ x: 0, y: y - item.y })} />
              {!isShape && (
                <>
                  <Num label="Ширина, м" value={item.w ?? 0.6} min={0.01} save={(w) => set({ w })} />
                  <Num label="Глубина, м" value={item.h ?? 0.6} min={0.01} save={(h) => set({ h })} />
                </>
              )}
              {item.kind !== 'door' && (
                <Num
                  label="Угол, °"
                  value={item.angle ?? 0}
                  min={-360}
                  max={360}
                  step={1}
                  save={(angle) => {
                    const turn = angle - (item.angle ?? 0)
                    set({ angle, polygon: item.polygon?.map((p) => rotate(p, turn, item)) })
                  }}
                />
              )}
            </Pair>
            {item.kind === 'room' && (
              <Button
                label="Ось по длинной стене"
                width="100%"
                onClick={() => {
                  const [a, z] = edgesOf(item.polygon!).reduce((x, y) =>
                    Math.hypot(y[1].x - y[0].x, y[1].y - y[0].y) >
                    Math.hypot(x[1].x - x[0].x, x[1].y - x[0].y)
                      ? y
                      : x
                  )
                  set({ angle: heading(a, z) })
                }}
              />
            )}
          </>
        )}
      </More>
      {isShape && <More title="Углы">{() => <Contour item={item} commit={commit} />}</More>}
      {!structural(item) && (
        <More title={item.kind === 'door' ? 'Стена и комната' : 'Опора и комната'}>
          {() => (
            <>
              <Support b={b} item={item} commit={commit} />
              <Pick
                label="Комната"
                items={rooms}
                value={item.room}
                empty="Вне комнат"
                describe={describeObject(b)}
                save={(room) => set({ room })}
              />
              {item.kind === 'seat' && (
                <Selector
                  label="Стул"
                  width="100%"
                  value={props.side || 'left'}
                  options={[
                    { value: 'left', label: 'Слева' },
                    { value: 'right', label: 'Справа' },
                  ]}
                  onChange={(v) => prop('side', v)}
                />
              )}
            </>
          )}
        </More>
      )}
      {(item.kind === 'wall' || item.kind === 'door') && (
        <More title="Соседние комнаты">
          {() => (
            <>
              {connects.map((id) => (
                <CheckboxInput
                  key={id}
                  label={nameOf(
                    b,
                    rooms.find((r) => r.id === id) ?? { ...item, name: id, kind: 'room', props: {} }
                  )}
                  value
                  onChange={() => prop('connects', connects.filter((v) => v !== id).join())}
                />
              ))}
              <Pick
                label="Добавить комнату"
                items={rooms.filter((r) => !connects.includes(r.id))}
                empty="Выберите"
                describe={describeObject(b)}
                save={(id) => id && prop('connects', [...connects, id].join())}
              />
            </>
          )}
        </More>
      )}
      <More title="Поиск и видимость">
        {() => (
          <>
            <Field
              label="Синонимы через запятую"
              value={props.aliases ?? ''}
              save={(v) => prop('aliases', v)}
            />
            <When label="Показывать с" value={props.visibleFrom} save={(v) => prop('visibleFrom', v)} />
            <When label="Показывать до" value={props.visibleUntil} save={(v) => prop('visibleUntil', v)} />
            <DateInput
              label="Проверено на месте"
              width="100%"
              hasClear
              value={(props.checked || undefined) as ISODateString | undefined}
              onChange={(v) => prop('checked', v ?? '')}
            />
            {item.kind === 'room' && (
              <Field label="ИСУ" value={item.isu ?? ''} save={(isu) => set({ isu: isu || undefined })} />
            )}
            <Text type="supporting" color="secondary" className="editor-code">
              {item.id}
            </Text>
          </>
        )}
      </More>
      {props.templateId && (
        <More title={`Шаблон «${b.templates?.[props.templateId]?.name ?? 'удалён'}»`}>
          {() => (
            <>
              <CheckboxInput
                label="Не менять вместе с шаблоном"
                description={
                  props.templateOverride === 'true'
                    ? 'Размер здесь уже изменён вручную'
                    : `Версия ${props.templateVersion}`
                }
                value={props.templatePinned === 'true'}
                onChange={(on) => prop('templatePinned', on ? 'true' : '')}
              />
              <Button
                label="Отделить от шаблона"
                width="100%"
                onClick={() =>
                  set({
                    props: Object.fromEntries(
                      Object.entries(props).filter(([k]) => !k.startsWith('template'))
                    ),
                  })
                }
              />
            </>
          )}
        </More>
      )}
    </VStack>
  )
}
