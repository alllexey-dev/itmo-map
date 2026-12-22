import { useMemo, useState, type ReactNode } from 'react'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { List, ListItem } from '@astryxdesign/core/List'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { Selector } from '@astryxdesign/core/Selector'
import { VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Token } from '@astryxdesign/core/Token'
import {
  BrickWall,
  DoorOpen,
  Download,
  Ellipsis,
  FileDown,
  ListOrdered,
  Plus,
  RectangleHorizontal,
  Route,
  Ruler,
  Search,
  Shapes,
  Square,
} from 'lucide-react'
import type { Building, MapObject } from '../model'
import { findPlaces, floorText, purpose, typeName, type Index } from '../viewer/catalog'
import { Furnishings } from '../viewer/MapView'
import { PlaceIcon } from '../viewer/symbols'
import type { Tool } from './Canvas'
import { nameOf, seatsText } from './changes'
import { DEMO_CATEGORY, targets } from './Exact'
import { Note } from './Fields'
import { exportJSON } from './library'
import { build, equipment, FURNITURE, PASSAGES, templates, type Stamp } from './plan'

const empty: Building = {
  id: '',
  name: '',
  lat: 0,
  lon: 0,
  bearing: 0,
  objects: [],
  types: {},
  nodes: [],
  edges: [],
}
/** The thing itself, drawn as it will stand on the plan. */
function Picture({ b, t }: { b?: Building; t: Stamp }) {
  const items = useMemo(
    () => build({ ...empty, templates: b?.templates }, t, { x: 0, y: 0, angle: 0, level: 0 }),
    [b?.templates, t]
  )
  const height = Math.max(2.1, t.h + 0.2),
    width = Math.max(3.2, t.w + 0.4)
  return (
    <svg
      className="editor-picture"
      viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`}
      aria-hidden="true"
    >
      <Furnishings items={items.filter((o) => !o.polygon)} scale={40} />
    </svg>
  )
}

function Tile({
  label,
  isOn,
  onClick,
  children,
}: {
  label: string
  isOn: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button type="button" className="editor-tile" aria-pressed={isOn} onClick={onClick}>
      <span className="editor-tile-art">{children}</span>
      <span>{label}</span>
    </button>
  )
}
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <VStack gap={2}>
      <Text type="supporting" color="secondary">
        {title}
      </Text>
      <div className="editor-tiles">{children}</div>
    </VStack>
  )
}

export type Tab = 'things' | 'seats' | 'objects'
interface Props {
  building: Building
  index: Index
  level: number
  room?: MapObject
  isAdmin: boolean
  tool: Tool
  tab: Tab
  setTab: (tab: Tab) => void
  setTool: (tool: Tool) => void
  setRoom: (id?: string) => void
  selected: string[]
  open: (o: MapObject) => void
  numberAll: () => void
  resizeTemplate: (id: string) => void
  editTypes: () => void
  transfer: () => void
  /** Checking routes, while the passages are open. */
  routes: ReactNode
}

export function Library(props: Props) {
  const { building, index, tool, tab, setTab, setTool, open } = props
  const [text, setText] = useState('')
  const q = text.trim().toLowerCase()
  const found = useMemo(
    () =>
      q
        ? findPlaces(index, q)
            .filter((o) => o.kind !== 'seat')
            .slice(0, 12)
        : [],
    [index, q]
  )
  const stamps = useMemo(
    () => [...FURNITURE, ...equipment(building), ...PASSAGES, ...templates(building)],
    [building]
  )
  const kinds = q
    ? stamps.filter((t) =>
        [t.name, ...(building.types[t.kind]?.aliases ?? [])].join(' ').toLowerCase().includes(q)
      )
    : []
  function go(o: MapObject) {
    open(o)
    setText('')
  }
  const isOn = (t: Stamp) => tool.id === 'place' && tool.stamp.id === t.id
  const put = (t: Stamp) => setTool(isOn(t) ? { id: 'select' } : { id: 'place', stamp: t })
  const thing = (t: Stamp) => (
    <Tile key={t.id} label={t.name} isOn={isOn(t)} onClick={() => put(t)}>
      {['desk', 'chair', 'seat'].includes(t.kind) ? <Picture t={t} /> : <PlaceIcon b={building} k={t.kind} />}
    </Tile>
  )

  if (tool.id === 'paths')
    return (
      <aside className="editor-library" aria-label="Проходы">
        <VStack gap={4} padding={3}>
          <VStack gap={0.5}>
            <Text weight="medium">Проходы и маршруты</Text>
            <Note>
              Точек на этаже {building.nodes.filter((n) => n.level === props.level).length}, связей в здании{' '}
              {building.edges.length}
            </Note>
          </VStack>
          <Button
            label="Добавить точку"
            icon={<Plus size={16} />}
            width="100%"
            variant={tool.isAdding ? 'primary' : 'secondary'}
            onClick={() => setTool({ id: 'paths', isAdding: !tool.isAdding })}
          />
          {props.routes}
          <Button label="Готово" width="100%" onClick={() => setTool({ id: 'select' })} />
        </VStack>
      </aside>
    )
  return (
    <aside className="editor-library plan-tokens" aria-label="Библиотека">
      <VStack gap={4} padding={3}>
        <TextInput
          label="Найти комнату или мебель"
          isLabelHidden
          type="search"
          hasClear
          placeholder="Комната или мебель"
          startIcon={<Search size={16} />}
          value={text}
          onChange={setText}
          onEnter={() => found[0] && go(found[0])}
        />
        {q ? (
          <>
            {kinds.length > 0 && <Group title="Поставить">{kinds.map(thing)}</Group>}
            {found.length > 0 && (
              <List aria-label="Найденные места">
                {found.map((o) => (
                  <ListItem
                    key={o.id}
                    label={nameOf(building, o)}
                    description={[o.props?.title ? o.name : '', floorText(o.level)]
                      .filter(Boolean)
                      .join(' · ')}
                    onClick={() => go(o)}
                  />
                ))}
              </List>
            )}
            {!kinds.length && !found.length && <Text color="secondary">Ничего не нашлось</Text>}
          </>
        ) : (
          <>
            <SegmentedControl
              label="Панель"
              layout="fill"
              size="sm"
              value={tab}
              onChange={(v) => setTab(v as Tab)}
            >
              <SegmentedControlItem value="things" label="Добавить" />
              <SegmentedControlItem value="seats" label="Места" />
              <SegmentedControlItem value="objects" label="Всё" />
            </SegmentedControl>
            {tab === 'things' ? (
              <Things {...props} thing={thing} />
            ) : tab === 'seats' ? (
              <Roster {...props} />
            ) : (
              <Objects key={props.level} {...props} />
            )}
          </>
        )}
      </VStack>
    </aside>
  )
}

function Things({
  building,
  isAdmin,
  tool,
  setTool,
  thing,
  resizeTemplate,
  editTypes,
  transfer,
}: Props & { thing: (t: Stamp) => ReactNode }) {
  const simple = (next: Tool, label: string, icon: ReactNode) => {
    const isOn = tool.id === next.id && !(next.id === 'room' && tool.id === 'room' && tool.kind !== next.kind)
    return (
      <Tile label={label} isOn={isOn} onClick={() => setTool(isOn ? { id: 'select' } : next)}>
        {icon}
      </Tile>
    )
  }
  const saved = templates(building)
  return (
    <>
      <Group title="Мебель">{FURNITURE.map(thing)}</Group>
      <Group title="Оснащение">{equipment(building).map(thing)}</Group>
      <Group title="План">
        {simple({ id: 'room', kind: 'room' }, 'Комната', <Square size={20} />)}
        {simple({ id: 'room', kind: 'corridor' }, 'Коридор', <RectangleHorizontal size={20} />)}
        {simple({ id: 'wall' }, 'Стена', <BrickWall size={20} />)}
        {simple({ id: 'door' }, 'Дверь', <DoorOpen size={20} />)}
        {PASSAGES.map(thing)}
        {simple({ id: 'paths' }, 'Проходы', <Route size={20} />)}
      </Group>
      <VStack gap={2}>
        <Text type="supporting" color="secondary">
          Шаблоны
        </Text>
        {saved.length ? (
          <List aria-label="Шаблоны">
            {saved.map((t) => (
              <ListItem
                key={t.id}
                label={t.name}
                startContent={<Picture b={building} t={t} />}
                isSelected={tool.id === 'place' && tool.stamp.id === t.id}
                onClick={() =>
                  setTool(
                    tool.id === 'place' && tool.stamp.id === t.id
                      ? { id: 'select' }
                      : { id: 'place', stamp: t }
                  )
                }
                endContent={
                  <DropdownMenu
                    alignment="end"
                    hasChevron={false}
                    button={{
                      label: 'Действия с шаблоном ' + t.name,
                      variant: 'ghost',
                      size: 'sm',
                      isIconOnly: true,
                      icon: <Ellipsis size={16} />,
                    }}
                    items={[
                      ...(building.templates![t.kind].objects.length
                        ? [
                            {
                              label: 'Изменить размеры',
                              icon: <Ruler size={16} />,
                              onClick: () => resizeTemplate(t.kind),
                            },
                          ]
                        : []),
                      {
                        label: 'Скачать',
                        icon: <Download size={16} />,
                        onClick: () =>
                          exportJSON(
                            { format: 'studio/templates-1', templates: [building.templates![t.kind]] },
                            'template'
                          ),
                      },
                    ]}
                  />
                }
              />
            ))}
          </List>
        ) : (
          <Note>Выберите мебель и сохраните её как шаблон, чтобы ставить целиком</Note>
        )}
      </VStack>
      <VStack gap={1}>
        <Button
          label="Импорт и экспорт"
          variant="ghost"
          size="sm"
          width="100%"
          icon={<FileDown size={16} />}
          onClick={transfer}
        />
        {isAdmin && (
          <Button
            label="Типы оснащения"
            variant="ghost"
            size="sm"
            width="100%"
            icon={<Shapes size={16} />}
            onClick={editTypes}
          />
        )}
      </VStack>
    </>
  )
}

const byNumber = new Intl.Collator('ru', { numeric: true })
function Roster({ building, room, level, tool, setTool, setRoom, selected, open, numberAll }: Props) {
  const rooms = useMemo(() => new Map(building.objects.map((o) => [o.id, o])), [building])
  const seats = useMemo(
    () =>
      building.objects
        .filter((o) => o.kind === 'seat' && (room ? o.room === room.id : o.level === level))
        .sort((a, b) => Number(!!a.name) - Number(!!b.name) || byNumber.compare(a.name, b.name)),
    [building, room, level]
  )
  const bound = seats.filter((s) => s.booking?.confirmed).length
  const missing =
    building.id === 'demo'
      ? targets.filter(
          (n) =>
            !building.objects.some(
              ({ booking: v }) => v?.confirmed && v.category === DEMO_CATEGORY && v.target === n
            )
        )
      : []
  return (
    <VStack gap={3}>
      <VStack gap={0.5}>
        <Text weight="medium">{room ? nameOf(building, room) : floorText(level)}</Text>
        <Note>
          {seats.length ? `${seatsText(seats.length)}, с бронью ${bound}` : 'Здесь нет рабочих мест'}
        </Note>
      </VStack>
      {room && (
        <>
          {seats.length > 0 && (
            <Button
              label="Пронумеровать по клику"
              size="sm"
              width="100%"
              variant={tool.id === 'number' ? 'primary' : 'secondary'}
              icon={<ListOrdered size={16} />}
              onClick={() => (tool.id === 'number' ? setTool({ id: 'select' }) : numberAll())}
            />
          )}
          <Button
            label="Места всего этажа"
            size="sm"
            variant="ghost"
            width="100%"
            onClick={() => setRoom(undefined)}
          />
        </>
      )}
      {missing.length > 0 && <Note>Без места на плане остались брони {missing.join(', ')}</Note>}
      {seats.length > 0 && (
        <List aria-label="Рабочие места">
          {seats.map((s) => {
            const home = room ? undefined : rooms.get(s.room ?? '')
            return (
              <ListItem
                key={s.id}
                label={s.name ? 'Место ' + s.name : 'Без номера'}
                description={room ? undefined : home ? nameOf(building, home) : 'Вне комнаты'}
                isSelected={selected.includes(s.id)}
                endContent={
                  !s.name ? (
                    <Badge variant="warning" label="!" />
                  ) : !s.booking ? (
                    <Token label="Без брони" size="sm" />
                  ) : !s.booking.confirmed ? (
                    <Badge variant="warning" label="Проверить" />
                  ) : (
                    <Text type="supporting" color="secondary">
                      бронь {s.booking.target}
                    </Text>
                  )
                }
                onClick={() => open(s)}
              />
            )
          })}
        </List>
      )}
    </VStack>
  )
}

const PAGE = 100
/** Everything on the floor, the way to an object that is hard to hit on the plan. */
function Objects({ building, level, selected, open }: Props) {
  const [text, setText] = useState('')
  const [kind, setKind] = useState<string | null>(null)
  const [limit, setLimit] = useState(PAGE)
  // Walls have no names and there are many of them: they go last.
  const floor = useMemo(
    () =>
      building.objects
        .filter((o) => o.level === level)
        .sort((a, b) => Number(a.kind === 'wall') - Number(b.kind === 'wall')),
    [building, level]
  )
  const kinds = useMemo(() => {
    const names = new Map<string, number>()
    for (const o of floor) names.set(o.kind, (names.get(o.kind) ?? 0) + 1)
    return [...names].map(([value, n]) => ({ value, label: `${typeName(building, value)} · ${n}` }))
  }, [building, floor])
  const q = text.trim().toLowerCase()
  const found = floor.filter(
    (o) =>
      (!kind || o.kind === kind) &&
      (!q ||
        [typeName(building, purpose(o)), o.name, o.id, ...Object.values(o.props ?? {})]
          .join(' ')
          .toLowerCase()
          .includes(q))
  )
  const n = (k: string) => floor.filter((o) => o.kind === k).length
  return (
    <VStack gap={3}>
      <VStack gap={0.5}>
        <Text weight="medium">{floorText(level)}</Text>
        <Note>
          Помещений {n('room')}, рабочих мест {n('seat')}
        </Note>
      </VStack>
      <Selector
        label="Тип"
        isLabelHidden
        width="100%"
        size="sm"
        hasClear
        hasSearch={kinds.length > 8}
        placeholder="Любой тип"
        value={kind}
        options={kinds}
        onChange={(v) => {
          setKind(v)
          setLimit(PAGE)
        }}
      />
      <TextInput
        label="Найти на этаже"
        isLabelHidden
        type="search"
        size="sm"
        hasClear
        placeholder="Название, свойство или ID"
        value={text}
        onChange={(v) => {
          setText(v)
          setLimit(PAGE)
        }}
      />
      {found.length ? (
        <List aria-label="Объекты этажа">
          {found.slice(0, limit).map((o) => (
            <ListItem
              key={o.id}
              label={nameOf(building, o)}
              description={o.name && nameOf(building, o) !== o.name ? typeName(building, o.kind) : undefined}
              isSelected={selected.includes(o.id)}
              onClick={() => open(o)}
            />
          ))}
        </List>
      ) : (
        <Text color="secondary">Ничего не нашлось</Text>
      )}
      {found.length > limit && (
        <Button
          label={`Ещё ${Math.min(PAGE, found.length - limit)} из ${found.length}`}
          size="sm"
          width="100%"
          onClick={() => setLimit(limit + PAGE)}
        />
      )}
    </VStack>
  )
}
