import { useState } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { ButtonGroup } from '@astryxdesign/core/ButtonGroup'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Selector } from '@astryxdesign/core/Selector'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import {
  AlignHorizontalJustifyCenter,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignVerticalJustifyCenter,
  AlignVerticalSpaceAround,
  BookmarkPlus,
  Copy,
  FlipHorizontal2,
  ListOrdered,
  Minus,
  Plus,
  RotateCw,
  Trash2,
} from 'lucide-react'
import { orient } from '../frame'
import type { Building, MapObject } from '../model'
import { floorText } from '../viewer/catalog'
import { count, nameOf, numbersText, seatsText } from './changes'
import { resized } from './Canvas'
import { Binding, Exact, TypeFields, withProp } from './Exact'
import { Field, Frame, More, Num, Pair } from './Fields'
import { structural } from './geometry'
import { area, deskOf, kidsOf, rename, seat, seatsOn, type Edit } from './plan'

export interface Actions {
  close: () => void
  commit: (edits: Edit[], select?: string[]) => void
  apply: (next: Building) => void
  duplicate: () => void
  turn: (angle: number) => void
  remove: () => void
  /** One line through the first object, in its own direction. */
  align: () => void
  spread: () => void
  /** The middles on one line of the plan, or at equal distances along it. */
  line: (axis: 'x' | 'y', isEven: boolean) => void
  repeat: (dx: number, dy: number, times: number) => void
  saveTemplate: () => void
  number: () => void
  select: (ids: string[]) => void
}

function Tools({ a, isTurnable = true }: { a: Actions; isTurnable?: boolean }) {
  return (
    <HStack gap={1}>
      {isTurnable && (
        <IconButton
          label="Повернуть"
          tooltip="Повернуть · R"
          icon={<RotateCw size={16} />}
          onClick={() => a.turn(90)}
        />
      )}
      <IconButton
        label="Дублировать"
        tooltip="Дублировать · ⌘D"
        icon={<Copy size={16} />}
        onClick={a.duplicate}
      />
      <IconButton
        label="Сохранить как шаблон"
        tooltip="Сохранить как шаблон"
        icon={<BookmarkPlus size={16} />}
        onClick={a.saveTemplate}
      />
      <IconButton label="Удалить" tooltip="Удалить · Del" icon={<Trash2 size={16} />} onClick={a.remove} />
    </HStack>
  )
}

/** Copies at a step given in metres: rows of desks in a lecture hall. */
function Repeat({ a }: { a: Actions }) {
  const [step, setStep] = useState({ x: 1.75, y: 0 })
  const [times, setTimes] = useState(2)
  return (
    <More title="Повторить с шагом">
      {() => (
        <>
          <Pair>
            <Num label="Вправо, м" value={step.x} save={(x) => setStep({ ...step, x })} />
            <Num label="Вниз, м" value={step.y} save={(y) => setStep({ ...step, y })} />
            <Num label="Копий" value={times} min={1} max={64} step={1} digits={0} save={setTimes} />
          </Pair>
          <Button label="Повторить" width="100%" onClick={() => a.repeat(step.x, step.y, times)} />
        </>
      )}
    </More>
  )
}

function Desk({ b, desk, a }: { b: Building; desk: MapObject; a: Actions }) {
  const kids = kidsOf(b.objects, desk.id)
  const left = seatsOn(desk, kids, 'left'),
    right = seatsOn(desk, kids, 'right')
  const room = b.objects.find((o) => o.id === desk.room)
  const seats = [...left, ...right]
  const others = b.objects.filter(
    (o) => o.kind === 'seat' && o.room === desk.room && deskOf(o) !== desk.id && o.name
  )
  // Sides are named by where they are on the screen, not in the desk's own frame.
  const d = orient({ x: -1, y: 0 }, (desk.angle ?? 0) - b.bearing)
  const isAcross = Math.abs(d.x) > Math.abs(d.y)
  const names = isAcross ? ['Слева', 'Справа'] : ['Сверху', 'Снизу']
  const columns = [
    { side: 'left' as const, seats: left },
    { side: 'right' as const, seats: right },
  ]
  if (isAcross ? d.x > 0 : d.y > 0) columns.reverse()
  const along = orient({ x: 0, y: 1 }, (desk.angle ?? 0) - b.bearing)
  const isReversed = isAcross ? along.y < 0 : along.x < 0
  const set = (n: number, m: number) => a.commit(seat(desk, desk, kids, n, m))
  return (
    <Frame
      title={nameOf(b, desk)}
      hint={[room && (room.name || nameOf(b, room)), numbersText(seats) || seatsText(seats.length)]
        .filter(Boolean)
        .join(' · ')}
      close={a.close}
    >
      <div className="editor-sides">
        {columns.map(({ side, seats: own }, i) => {
          const change = (n: number) =>
            side === 'left' ? set(left.length + n, right.length) : set(left.length, right.length + n)
          return (
            <VStack key={side} gap={2}>
              <HStack hAlign="between" vAlign="center">
                <Text type="supporting" color="secondary">
                  {names[i]}
                </Text>
                <ButtonGroup label={`Места: ${names[i].toLowerCase()}`} size="sm">
                  <IconButton
                    label="Убрать место"
                    icon={<Minus size={14} />}
                    isDisabled={!own.length}
                    onClick={() => change(-1)}
                  />
                  <IconButton
                    label="Добавить место"
                    icon={<Plus size={14} />}
                    isDisabled={own.length > 11}
                    onClick={() => change(1)}
                  />
                </ButtonGroup>
              </HStack>
              {(isReversed ? [...own].reverse() : own).map((s) => (
                <Field
                  key={s.id}
                  label="Номер места"
                  isLabelHidden
                  placeholder="Номер"
                  value={s.name}
                  taken={(v) =>
                    v && [...others, ...seats.filter((o) => o !== s)].some((o) => o.name === v)
                      ? 'Уже есть'
                      : undefined
                  }
                  save={(name) => a.commit([rename(s, name)])}
                />
              ))}
            </VStack>
          )
        })}
      </div>
      {seats.some((s) => !s.name) && (
        <Button
          label="Дать свободные номера"
          icon={<ListOrdered size={16} />}
          width="100%"
          onClick={a.number}
        />
      )}
      <Pair>
        <Num
          label="Ширина, м"
          value={desk.w ?? 0.6}
          min={0.2}
          max={20}
          save={(w) => a.apply(resized(b, desk, { w }))}
        />
        <Num
          label="Длина, м"
          value={desk.h ?? 0.6}
          min={0.2}
          max={20}
          save={(h) => a.apply(resized(b, desk, { h }))}
        />
      </Pair>
      <Tools a={a} />
      <VStack gap={2}>
        <Repeat a={a} />
        <Exact b={b} item={desk} commit={a.commit} />
      </VStack>
    </Frame>
  )
}

function Seat({ b, item, a }: { b: Building; item: MapObject; a: Actions }) {
  const others = b.objects.filter((o) => o.kind === 'seat' && o.room === item.room && o.id !== item.id)
  const desk = deskOf(item)
  return (
    <Frame title={nameOf(b, item)} hint={desk ? 'За столом' : 'Стоит отдельно'} close={a.close}>
      <Field
        label="Номер"
        value={item.name}
        placeholder="Без номера студенты его не увидят"
        taken={(v) => (v && others.some((o) => o.name === v) ? 'Такой номер уже есть' : undefined)}
        save={(name) => a.commit([rename(item, name)])}
      />
      <Binding key={`${item.booking?.target}`} b={b} item={item} commit={a.commit} />
      <Field
        label="Что рядом"
        rows={2}
        placeholder="Например, у окна"
        value={item.props?.description ?? ''}
        save={(v) => a.commit([withProp(item, 'description', v)])}
      />
      {desk ? <Button label="К столу" width="100%" onClick={() => a.select([desk])} /> : <Tools a={a} />}
      <VStack gap={2}>
        {!desk && <Repeat a={a} />}
        <Exact b={b} item={item} commit={a.commit} />
      </VStack>
    </Frame>
  )
}

const ROOM_TYPES = [
  ['education', 'Аудитория'],
  ['office', 'Кабинет'],
  ['coworking', 'Коворкинг'],
  ['meetingroom', 'Переговорная'],
  ['conferenceroom', 'Зал'],
  ['library', 'Библиотека'],
  ['canteen', 'Столовая'],
  ['cloakroom', 'Гардероб'],
  ['restroom.unisex', 'Общий туалет'],
  ['restroom.male', 'Мужской туалет'],
  ['restroom.female', 'Женский туалет'],
  ['unspecified', 'Другое'],
]
function Room({ b, room, a }: { b: Building; room: MapObject; a: Actions }) {
  const seats = b.objects.filter((o) => o.kind === 'seat' && o.room === room.id)
  const type = room.props?.subclass || 'unspecified'
  const options = ROOM_TYPES.map(([value, label]) => ({ value, label }))
  if (!ROOM_TYPES.some(([v]) => v === type)) options.push({ value: type, label: 'Как в источнике' })
  return (
    <Frame
      title={nameOf(b, room)}
      hint={[
        room.polygon && `${Math.round(area(room.polygon))} м²`,
        seats.length > 0 && seatsText(seats.length),
        floorText(room.level),
      ]
        .filter(Boolean)
        .join(' · ')}
      close={a.close}
    >
      <Field
        label={room.kind === 'room' ? 'Номер' : 'Подпись'}
        value={room.name}
        save={(name) => a.commit([{ ...room, name }])}
      />
      {room.kind === 'room' && (
        <>
          <Field
            label="Название"
            value={room.props?.title ?? ''}
            placeholder="Если есть"
            save={(v) => a.commit([withProp(room, 'title', v)])}
          />
          <Selector
            label="Что здесь"
            width="100%"
            value={type}
            options={options}
            onChange={(v) => a.commit([withProp(room, 'subclass', v)])}
          />
        </>
      )}
      <Button
        label={room.kind === 'room' ? 'Удалить комнату' : 'Удалить коридор'}
        icon={<Trash2 size={16} />}
        width="100%"
        onClick={a.remove}
      />
      <Exact b={b} item={room} commit={a.commit} />
    </Frame>
  )
}

function Many({ b, chosen, a }: { b: Building; chosen: MapObject[]; a: Actions }) {
  const seats = chosen.flatMap((o) => (o.kind === 'seat' ? [o] : kidsOf(b.objects, o.id)))
  const isFurniture = !chosen.some(structural)
  const [first] = chosen
  const resize = (size: Partial<MapObject>) =>
    a.apply(
      chosen.reduce(
        (next, o) =>
          resized(
            next,
            next.objects.find((v) => v.id === o.id)!,
            size
          ),
        b
      )
    )
  return (
    <Frame
      title={count(chosen.length, ['объект', 'объекта', 'объектов'])}
      hint={seats.length ? seatsText(seats.filter((s) => s.kind === 'seat').length) : undefined}
      close={a.close}
    >
      <VStack gap={2}>
        {isFurniture && (
          <>
            <Button
              label="Выровнять в ряд"
              icon={<AlignStartHorizontal size={16} />}
              width="100%"
              onClick={a.align}
            />
            <Button
              label="Одинаковые промежутки"
              icon={<AlignHorizontalSpaceAround size={16} />}
              width="100%"
              isDisabled={chosen.length < 3}
              onClick={a.spread}
            />
          </>
        )}
        {seats.some((s) => s.kind === 'seat' && !s.name) && (
          <Button
            label="Дать свободные номера"
            icon={<ListOrdered size={16} />}
            width="100%"
            onClick={a.number}
          />
        )}
      </VStack>
      <Tools a={a} />
      <VStack gap={2}>
        <More title="Точно по осям плана">
          {() => (
            <>
              <HStack gap={1}>
                <IconButton
                  label="Одна координата X"
                  tooltip="Одна координата X"
                  icon={<AlignHorizontalJustifyCenter size={16} />}
                  onClick={() => a.line('x', false)}
                />
                <IconButton
                  label="Одна координата Y"
                  tooltip="Одна координата Y"
                  icon={<AlignVerticalJustifyCenter size={16} />}
                  onClick={() => a.line('y', false)}
                />
                <IconButton
                  label="Разнести поровну по X"
                  tooltip="Разнести поровну по X"
                  icon={<AlignHorizontalSpaceAround size={16} />}
                  isDisabled={chosen.length < 3}
                  onClick={() => a.line('x', true)}
                />
                <IconButton
                  label="Разнести поровну по Y"
                  tooltip="Разнести поровну по Y"
                  icon={<AlignVerticalSpaceAround size={16} />}
                  isDisabled={chosen.length < 3}
                  onClick={() => a.line('y', true)}
                />
              </HStack>
              {chosen.every((o) => !o.polygon?.length) && (
                <Pair>
                  <Num label="Ширина всем, м" value={first.w ?? 0.6} min={0.01} save={(w) => resize({ w })} />
                  <Num
                    label="Глубина всем, м"
                    value={first.h ?? 0.6}
                    min={0.01}
                    save={(h) => resize({ h })}
                  />
                </Pair>
              )}
            </>
          )}
        </More>
        {isFurniture && <Repeat a={a} />}
      </VStack>
    </Frame>
  )
}

export function Inspector({ b, chosen, a }: { b: Building; chosen: MapObject[]; a: Actions }) {
  if (!chosen.length) return null
  if (chosen.length > 1) return <Many key={chosen.map((o) => o.id).join()} b={b} chosen={chosen} a={a} />
  const [o] = chosen
  if (o.kind === 'desk') return <Desk key={o.id} b={b} desk={o} a={a} />
  if (o.kind === 'seat') return <Seat key={o.id} b={b} item={o} a={a} />
  if (o.kind === 'room' || o.kind === 'corridor') return <Room key={o.id} b={b} room={o} a={a} />
  if (o.kind === 'wall') {
    const [p, q] = [o.polygon![0], o.polygon!.at(-1)!]
    return (
      <Frame
        key={o.id}
        title={o.name || 'Стена'}
        hint={`${Math.hypot(p.x - q.x, p.y - q.y)
          .toFixed(1)
          .replace('.', ',')} м`}
        close={a.close}
      >
        {/* An imported wall is the line of one of its sides: it has no thickness to set. */}
        {!!o.h && (
          <Num label="Толщина, м" value={o.h} min={0.05} max={2} save={(h) => a.commit([{ ...o, h }])} />
        )}
        <Button label="Удалить стену" icon={<Trash2 size={16} />} width="100%" onClick={a.remove} />
        <Field label="Подпись" value={o.name} save={(name) => a.commit([{ ...o, name }])} />
        <Exact b={b} item={o} commit={a.commit} />
      </Frame>
    )
  }
  if (o.kind === 'door')
    return (
      <Frame key={o.id} title={o.name || 'Дверь'} close={a.close}>
        <Num
          label="Ширина, м"
          value={o.w ?? 0.9}
          min={0.4}
          max={6}
          step={0.1}
          save={(w) => a.commit([{ ...o, w }])}
        />
        <HStack gap={1}>
          <IconButton
            label="Открывать в другую сторону"
            tooltip="Открывать в другую сторону · R"
            icon={<FlipHorizontal2 size={16} />}
            onClick={() => a.turn(180)}
          />
          <IconButton
            label="Удалить"
            tooltip="Удалить · Del"
            icon={<Trash2 size={16} />}
            onClick={a.remove}
          />
        </HStack>
        <Field label="Подпись" value={o.name} save={(name) => a.commit([{ ...o, name }])} />
        <Exact b={b} item={o} commit={a.commit} />
      </Frame>
    )
  const isFurniture = o.kind === 'chair'
  return (
    <Frame
      key={o.id}
      title={nameOf(b, o)}
      hint={isFurniture ? 'Просто мебель, без брони' : undefined}
      close={a.close}
    >
      <Field
        label="Подпись"
        value={o.name}
        placeholder={isFurniture ? 'Не нужна' : nameOf(b, { ...o, name: '' })}
        save={(name) => a.commit([{ ...o, name }])}
      />
      <TypeFields b={b} item={o} commit={a.commit} />
      <Tools a={a} />
      <VStack gap={2}>
        <Repeat a={a} />
        <Exact b={b} item={o} commit={a.commit} />
      </VStack>
    </Frame>
  )
}
