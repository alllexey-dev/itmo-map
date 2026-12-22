import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Collapsible } from '@astryxdesign/core/Collapsible'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Divider } from '@astryxdesign/core/Divider'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { Heading } from '@astryxdesign/core/Heading'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { List, ListItem } from '@astryxdesign/core/List'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { Selector } from '@astryxdesign/core/Selector'
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'
import { useMediaQuery } from '@astryxdesign/core/hooks'
import {
  ArrowDownUp,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  CornerUpRight,
  Crosshair,
  MapPin,
  Search,
  Share2,
  X,
} from 'lucide-react'
import type { Building, MapObject } from '../model'
import {
  fields,
  findPlaces,
  floor,
  floorText,
  format,
  groupName,
  indexPlaces,
  inspectable,
  isObject,
  numbered,
  purpose,
  readPoint,
  title,
  typeName,
  visible,
} from './catalog'
import { legs } from './layout'
import MapView from './MapView'
import { directions, type Place } from './routes'
import { Landmark, tint } from './symbols'
import {
  around,
  byWalk,
  closures,
  duration,
  itinerary,
  metres,
  minutes,
  isMeasured,
  variantName,
} from './trip'
import { useClock } from './useClock'
import './viewer.css'

type Side = 'start' | 'end'
type Trip = { start?: Place; end?: Place; pick?: Side }
type View = 'search' | 'point' | 'route' | 'nearby' | 'place' | 'category'
type Props = {
  building: Building
  /** An object from the address. */
  initialId?: string
  /** The plan of the draft: nothing to share yet. */
  preview?: boolean
  demo?: boolean
  /** Other plans of the service. */
  buildings?: { id: string; name: string; href: string }[]
  /** The address of a place, without it there is nothing to share. */
  linkTo?: (place: Place) => string
  /** The account and the services, when the page has no header. */
  account?: ReactNode
  onSelect?: (place?: Place) => void
}

const PAGE = 20
/** Categories people ask for most come first, the rest follow in the order of the index. */
const first = [
  'toilet',
  'coworking',
  'food',
  'cooler',
  'cloakroom',
  '@booking',
  'printer',
  'atm',
  'meeting',
  'student',
  'aid',
]
const byName = new Intl.Collator('ru', { numeric: true })
const isSmall = (o: MapObject) => ['seat', 'desk', 'chair'].includes(o.kind)

export default function Viewer(props: Props) {
  return <Plan key={JSON.stringify([props.building.id, props.initialId])} {...props} />
}

function Plan({
  building: source,
  initialId,
  preview,
  demo,
  buildings = [],
  linkTo,
  account,
  onSelect,
}: Props) {
  const { now, offline } = useClock(source)
  const building = useMemo(
    () => ({ ...source, objects: (source.objects ?? []).filter((o) => visible(o, now)) }),
    [source, now]
  )
  const index = useMemo(() => indexPlaces(building), [building])
  const places = useMemo(() => building.objects.filter(inspectable), [building])
  const levels = useMemo(
    () => [...new Set(building.objects.map((o) => o.level))].sort((a, b) => b - a),
    [building]
  )
  const [initial] = useState<Place | undefined>(() =>
    initialId
      ? building.objects.find((o) => o.id === initialId)
      : preview
        ? undefined
        : readPoint(location.search, levels)
  )

  const [level, setLevel] = useState(initial?.level ?? levels.find((l) => l === 0) ?? levels[0] ?? 0)
  const [place, select] = useState<Place | undefined>(initial)
  const [isMissing, setMissing] = useState(!!initialId && !initial)
  const [category, setCategory] = useState('')
  const [filters, setFilters] = useState<Record<string, string>>({})
  const [text, setText] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [searching, search] = useState(false)
  const [picking, setPicking] = useState(false)
  const [ranking, setRanking] = useState(false)
  const [trip, setTrip] = useState<Trip>()
  const [variant, setVariant] = useState(0)
  const [hover, point] = useState<string>()
  const [fit, center] = useState(0)
  const [link, setLink] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const aside = useRef<HTMLElement>(null)
  const narrow = useMediaQuery('(max-width: 760px)')
  const wide = useMediaQuery('(min-width: 1600px)')
  const medium = useMediaQuery('(min-width: 1200px)')
  const roomy = useMediaQuery('(min-width: 1000px)')
  const toast = useToast()
  const refit = () => center((n) => n + 1)

  const entrance = index.records.find((r) => r.k === 'entrance')?.o
  const directed = useMemo(
    () => (trip?.start && trip.end ? directions(building, trip.start, trip.end, now) : undefined),
    [building, trip, now]
  )
  const paths = directed?.paths ?? []
  const path = paths[variant] ?? paths[0]
  const way = useMemo(() => (path ? itinerary(path) : []), [path])
  const leg = path ? legs(path).find((l) => l.level === level) : undefined
  const at = Math.max(
    0,
    way.findIndex((l) => l.index === leg?.index)
  )
  const popular = useMemo(() => {
    const kinds = ['@booking', 'food', 'student', 'cloakroom', 'coworking', 'library']
    const found = kinds.map(
      (k) => index.records.find((r) => (k === '@booking' ? r.booking && r.o.kind !== 'seat' : r.k === k))?.o
    )
    const known = [...new Set(found.filter((o): o is MapObject => !!o))].slice(0, 4)
    return known.length
      ? known
      : index.records
          .filter((r) => !isSmall(r.o))
          .slice(0, 4)
          .map((r) => r.o)
  }, [index])
  const found = useMemo(
    () =>
      text.trim()
        ? findPlaces(index, text, '', {}, level).filter((o) => o.kind !== 'seat' || /мест/i.test(text))
        : popular,
    [index, text, level, popular]
  )
  const inCategory = useMemo(
    () => (category ? findPlaces(index, '', category, filters, level) : []),
    [index, category, filters, level]
  )
  const near = useMemo(
    () => (place && !trip ? byWalk(building, place, places, now) : []),
    [building, place, trip, places, now]
  )
  const shut = useMemo(() => closures(building.edges ?? [], now), [building, now])

  const view: View | undefined = searching
    ? 'search'
    : picking
      ? 'point'
      : trip
        ? 'route'
        : place
          ? ranking
            ? 'nearby'
            : 'place'
          : category
            ? 'category'
            : undefined
  const highlights = useMemo(
    () => (view === 'category' ? new Set(inCategory.map((o) => o.id)) : undefined),
    [view, inCategory]
  )
  const marks = useMemo(() => {
    const counts = new Map<number, number>()
    if (view === 'category' || (view === 'place' && category))
      for (const o of inCategory) counts.set(o.level, (counts.get(o.level) ?? 0) + 1)
    return counts
  }, [view, category, inCategory])

  useEffect(() => {
    aside.current?.scrollTo(0, 0)
    point(undefined)
  }, [view, place, trip])
  useEffect(() => setLimit(PAGE), [view, text, category])
  useEffect(() => onSelect?.(place), [place, onSelect])
  // A temporary object can go while its panel is open.
  useEffect(() => {
    const gone = (p?: Place) => isObject(p) && index.objects.get(p.id) !== p
    if (gone(place)) {
      select(undefined)
      setMissing(true)
    }
    if (gone(trip?.start) || gone(trip?.end)) setTrip(undefined)
  }, [index, place, trip])

  const name = (o: Place) => (isObject(o) && o.kind !== 'seat' && o.props?.title) || title(building, o)
  // "3 floor, next to 1316" without repeating the name or the floor of its group.
  function info(o: Place, withFloor = true) {
    if (!isObject(o)) return `${floorText(o.level)} · ${o.x.toFixed(1)}, ${o.y.toFixed(1)} м`
    const details = (index.details.get(o.id) ?? floorText(o.level)).split(' · ')
    return [numbered(o.name) && o.props?.title ? o.name : '', ...(withFloor ? details : details.slice(1))]
      .filter(Boolean)
      .join(' · ')
  }

  function endSearch() {
    search(false)
    setText('')
    input.current?.blur()
  }
  function startSearch() {
    setText('')
    flushSync(() => search(true))
    input.current?.focus()
  }
  /** Opens a place and goes to it; `isStill` leaves the plan where it is. */
  function open(o?: Place, isStill = false) {
    endSearch()
    setPicking(false)
    setRanking(false)
    setMissing(false)
    setTrip(undefined)
    select(o)
    if (o) setLevel(o.level)
    if (!isStill) refit()
  }
  function showCategory(k: string) {
    open()
    setFilters({})
    setCategory(k === category && !searching ? '' : k)
    const here = findPlaces(index, '', k).map((o) => o.level)
    if (k !== category && here.length && !here.includes(level))
      setLevel(here.sort((a, b) => Math.abs(a - level) - Math.abs(b - level))[0])
  }
  function go(next: Trip) {
    endSearch()
    setPicking(false)
    setVariant(0)
    if (!next.start || !next.end) {
      setTrip({ ...next, pick: next.start ? 'end' : 'start' })
      startSearch()
      return
    }
    setTrip({ start: next.start, end: next.end })
    setLevel(next.start.level)
    refit()
  }
  function choose(o: Place, isStill = false) {
    if (trip?.pick) go({ ...trip, [trip.pick]: o })
    else {
      if (searching) setCategory('')
      open(o, isStill)
    }
  }
  function pick(side: Side) {
    setTrip({ ...trip, pick: side })
    startSearch()
  }
  function back() {
    if (picking || searching) {
      setPicking(false)
      endSearch()
      if (trip) setTrip(trip.start && trip.end ? { ...trip, pick: undefined } : undefined)
      return
    }
    if (trip) {
      setTrip(undefined)
      if (place) setLevel(place.level)
      refit()
    } else if (place && ranking) return setRanking(false)
    else if (isObject(place) && place.kind === 'seat' && place.room && index.objects.has(place.room))
      return open(index.objects.get(place.room)!, true)
    else if (place) select(undefined)
    else setCategory('')
  }
  function show(step: number) {
    setLevel(way[step].level)
    refit()
  }
  function share(o: Place) {
    const url = linkTo!(o)
    const copied = navigator.clipboard?.writeText(url) ?? Promise.reject(new Error())
    // On a phone the toast lies over the buttons of the panel, so it is brief.
    copied
      .then(() => toast({ body: 'Ссылка скопирована', type: 'info', autoHideDuration: 2000 }))
      .catch(() => setLink(url))
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.metaKey || e.altKey || e.ctrlKey || link) return
      if (e.key === 'Escape' && view) {
        e.preventDefault()
        back()
      } else if (e.key === '/' && !(e.target as Element).closest?.('input,textarea')) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const mark = (kind: string) => (
    <Landmark b={building} kind={kind} color={tint(building, kind)} width={19} height={19} aria-hidden />
  )
  const header = (caption: string, hint?: string) => (
    <HStack gap={2} vAlign="start">
      <StackItem size="fill">
        <VStack gap={0.5}>
          <Heading level={3} accessibilityLevel={1}>
            {caption}
          </Heading>
          {hint && (
            <Text type="supporting" color="secondary">
              {hint}
            </Text>
          )}
        </VStack>
      </StackItem>
      <IconButton
        variant="ghost"
        size="sm"
        icon={<Icon icon={X} size="sm" />}
        label="Закрыть"
        onClick={back}
      />
    </HStack>
  )
  const row = (o: MapObject, end?: string, onClick = () => choose(o)) => (
    <ListItem
      key={o.id}
      label={name(o)}
      description={info(o) || undefined}
      startContent={mark(purpose(o))}
      endContent={
        end ? (
          <Text type="supporting" color="secondary">
            {end}
          </Text>
        ) : undefined
      }
      onClick={onClick}
    />
  )
  const more = (count: number) =>
    count > limit && <Button label="Показать ещё" variant="ghost" onClick={() => setLimit(limit + PAGE)} />
  const closed = shut.length > 0 && (
    <Collapsible trigger={<Text type="supporting">Перекрытия: {shut.length}</Text>}>
      <VStack gap={1}>
        {shut.map((s) => (
          <Text type="supporting" color="secondary" key={s}>
            {s}
          </Text>
        ))}
      </VStack>
    </Collapsible>
  )

  const options = found.filter((o) => o !== trip?.start && o !== trip?.end)
  const results = (
    <VStack padding={2} gap={1}>
      {!text.trim() && (
        <List aria-label="Другие способы">
          {trip?.pick === 'start' && entrance && trip.end !== entrance && row(entrance)}
          <ListItem
            label="Выбрать точку на плане"
            startContent={<Crosshair size={19} aria-hidden />}
            onClick={() => {
              endSearch()
              setPicking(true)
            }}
          />
        </List>
      )}
      {options.length ? (
        <List aria-label={text.trim() ? 'Результаты' : 'Популярные места'}>
          {options.slice(0, limit).map((o) => row(o))}
        </List>
      ) : (
        text.trim() && (
          <VStack padding={2} gap={1} role="status">
            <Text weight="medium">Ничего не нашлось</Text>
            <Text type="supporting" color="secondary">
              Проверьте номер или корпус
            </Text>
          </VStack>
        )
      )}
      {more(options.length)}
      {!text.trim() && closed && <VStack padding={2}>{closed}</VStack>}
    </VStack>
  )

  const pointing = (
    <VStack padding={4}>
      {header(
        'Нажмите на план',
        trip?.pick === 'start'
          ? 'Отсюда начнётся маршрут'
          : trip
            ? 'Сюда приведёт маршрут'
            : 'Место можно отправить ссылкой'
      )}
    </VStack>
  )

  // A block of neighbouring toilets is one destination, not three rows.
  const blocks = new Map<string, MapObject[]>()
  for (const o of inCategory) {
    const key = [o.level, name(o), numbered(o.name) ? o.id : info(o, false).split(' · ')[0]].join('|')
    blocks.set(key, [...(blocks.get(key) ?? []), o])
  }
  const shownBlocks = [...blocks.values()].slice(0, limit)
  const categories = [
    ...first.filter((k) => index.count.has(k)),
    ...index.categories.filter((k) => !first.includes(k)),
  ]
  // The choice of a building takes the room of a category or two.
  const step = wide ? 0 : medium ? 1 : roomy ? 2 : 3
  const fits = (buildings.length > 1 ? [6, 3, 2, 0] : [Infinity, 5, 3, 1])[step]
  const shown = narrow ? categories : categories.slice(0, fits)
  const rest = categories.slice(shown.length)
  const listing = category && (
    <VStack padding={4} gap={3}>
      {header(groupName(building, category), inCategory.length ? undefined : 'Ничего не нашлось')}
      {fields(building.types?.[category]).map(({ key, type }) => {
        const values = [
          ...new Set(places.filter((o) => o.kind === category).flatMap((o) => o.props?.[key] || [])),
        ].sort((a, b) => (type === 'number' ? Number(a) - Number(b) : byName.compare(a, b)))
        return (
          values.length > 0 && (
            <Selector
              key={key}
              label={key}
              hasClear
              placeholder="Любое значение"
              options={values.map((value) => ({ value, label: format(value) }))}
              value={filters[key] ?? null}
              onChange={(value) => setFilters({ ...filters, [key]: value ?? '' })}
            />
          )
        )
      })}
      {[...new Set(shownBlocks.map(([o]) => o.level))].map((l) => (
        <VStack key={l} gap={1}>
          <Text type="supporting" color="secondary">
            {floorText(l)}
          </Text>
          <List aria-label={floorText(l)}>
            {shownBlocks
              .filter(([o]) => o.level === l)
              .map(([o, ...same]) => (
                <ListItem
                  key={o.id}
                  label={name(o)}
                  description={(same.length ? info(o, false).split(' · ')[0] : info(o, false)) || undefined}
                  startContent={mark(category === '@booking' ? purpose(o) : category)}
                  endContent={
                    same.length ? (
                      <Text type="supporting" color="secondary">
                        {same.length + 1} рядом
                      </Text>
                    ) : undefined
                  }
                  onClick={() => choose(o)}
                />
              ))}
          </List>
        </VStack>
      ))}
      {more(blocks.size)}
    </VStack>
  )

  const object = isObject(place) ? place : undefined
  const parent = object?.room ? index.objects.get(object.room) : undefined
  const contents =
    object?.kind === 'room'
      ? places.filter((o) => o.room === object.id).sort((a, b) => byName.compare(a.name, b.name))
      : []
  const seats = contents.filter((o) => o.kind === 'seat' && o.name)
  const inside = contents.filter((o) => !seats.includes(o))
  const known = object ? fields(building.types?.[object.kind]).filter(({ key }) => object.props?.[key]) : []
  const isBookable = !!object && (object.booking?.confirmed || seats.some((o) => o.booking?.confirmed))
  const useful = around(near)
  const card = place && (
    <VStack padding={4} gap={3}>
      {header(name(place), info(place))}
      {isBookable && (
        <Text type="supporting">
          {demo
            ? 'Место для примера, забронировать его нельзя'
            : 'Свободное время и бронь — в приложении ITMO.Widgets'}
        </Text>
      )}
      <HStack gap={2}>
        <Button
          label="Маршрут"
          variant="primary"
          icon={<Icon icon={CornerUpRight} size="sm" />}
          onClick={() => go({ start: entrance === place ? undefined : entrance, end: place })}
        />
        {linkTo && !preview && (
          <IconButton
            label="Поделиться"
            tooltip="Поделиться"
            icon={<Icon icon={Share2} size="sm" />}
            onClick={() => share(place)}
          />
        )}
      </HStack>
      {object?.props?.description && <Text>{object.props.description}</Text>}
      {known.length > 0 && (
        <dl className="map-facts">
          {known.map(({ key }) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{format(object!.props![key])}</dd>
            </div>
          ))}
        </dl>
      )}
      {parent && <List aria-label="Помещение">{row(parent)}</List>}
      {seats.length > 0 && (
        <VStack gap={1}>
          <Text type="supporting" color="secondary">
            {typeName(building, 'seat') === 'Место' ? 'Места' : typeName(building, 'seat')}: {seats.length}
          </Text>
          <div className="map-seats">
            {seats.map((s) => (
              <Button
                key={s.id}
                label={title(building, s)}
                variant="secondary"
                width="100%"
                onClick={() => open(s)}
              >
                {s.name}
              </Button>
            ))}
          </div>
        </VStack>
      )}
      {inside.length > 0 && (
        <VStack gap={1}>
          <Text type="supporting" color="secondary">
            В помещении
          </Text>
          <List aria-label="В помещении">{inside.slice(0, limit).map((o) => row(o))}</List>
          {more(inside.length)}
        </VStack>
      )}
      {near.length > 0 && object?.kind !== 'seat' && (
        <>
          <Divider />
          <VStack gap={1}>
            {useful.length > 0 && (
              <>
                <Text type="supporting" color="secondary">
                  Рядом
                </Text>
                <List aria-label="Рядом">
                  {useful.map((n) => (
                    <ListItem
                      key={n.place.id}
                      label={name(n.place)}
                      startContent={mark(purpose(n.place))}
                      endContent={
                        <Text type="supporting" color="secondary">
                          {(n.floors ? floorText(n.place.level) + ' · ' : '') +
                            minutes(n.distance, n.floors) +
                            ' мин'}
                        </Text>
                      }
                      onClick={() => go({ start: place, end: n.place })}
                    />
                  ))}
                </List>
              </>
            )}
            <Button label="Всё рядом по длине пути" variant="ghost" onClick={() => setRanking(true)} />
          </VStack>
        </>
      )}
    </VStack>
  )

  const nearList = category ? near.filter((n) => inCategory.includes(n.place)) : near
  const kinds = index.categories.filter((k) => k !== '@booking')
  const surroundings = place && (
    <VStack padding={4} gap={3}>
      {header('Рядом', 'От: ' + name(place))}
      <Selector
        label="Что искать"
        hasClear
        placeholder="Все места"
        options={kinds.map((value) => ({ value, label: groupName(building, value) }))}
        value={category || null}
        onChange={(k) => {
          setFilters({})
          setCategory(k ?? '')
        }}
      />
      <Text type="supporting" color="secondary">
        По длине пути
        {near[0]?.start === 'nearest' ? ' от ближайшей точки' : near[0]?.start === 'door' ? ' от двери' : ''}.
        Только места с размеченным подходом.
      </Text>
      {nearList.length ? (
        <List aria-label="Рядом">
          {nearList
            .slice(0, limit)
            .map((n) => row(n.place, metres(n.distance), () => go({ start: place, end: n.place })))}
        </List>
      ) : (
        <Text>Сюда нет размеченных путей</Text>
      )}
      {more(nearList.length)}
    </VStack>
  )

  const end = (side: Side, letter: string, empty: string) => (
    <button type="button" className="map-end" onClick={() => pick(side)}>
      <b>{letter}</b>
      <span>{trip?.[side] ? name(trip[side]) : empty}</span>
    </button>
  )
  const notes =
    path &&
    directed &&
    [
      directed.start === 'door' && 'Начало пути — у двери помещения.',
      directed.start === 'nearest' &&
        'Начало пути — в ближайшей размеченной точке этажа, подход к ней не проверен.',
      directed.end === 'door' && 'Путь ведёт до двери, внутри ориентируйтесь по плану.',
      directed.end === 'nearest' &&
        'Путь ведёт до ближайшей размеченной точки этажа, последний участок не проверен.',
      !paths.some((p) => p.modes.includes('stepFree')) && 'Путь без ступеней не подтверждён.',
    ].filter(Boolean)
  const route = trip && (
    <VStack padding={narrow ? 3 : 4} gap={3}>
      <HStack gap={1} vAlign="center">
        <div className="map-ends">
          {end('start', 'А', 'Откуда')}
          {end('end', 'Б', 'Куда')}
        </div>
        <VStack gap={1}>
          <IconButton
            label="Закрыть маршрут"
            variant="ghost"
            size="sm"
            icon={<Icon icon={X} size="sm" />}
            onClick={back}
          />
          <IconButton
            label="Поменять местами"
            variant="ghost"
            size="sm"
            icon={<Icon icon={ArrowDownUp} size="sm" />}
            onClick={() => go({ start: trip.end, end: trip.start })}
          />
        </VStack>
      </HStack>
      {path ? (
        <>
          {paths.length > 1 && (
            <SegmentedControl
              label="Вариант пути"
              layout="fill"
              value={String(paths.indexOf(path))}
              onChange={(v) => {
                setVariant(+v)
                setLevel(trip.start!.level)
                refit()
              }}
            >
              {paths.map((p, i) => (
                <SegmentedControlItem key={i} value={String(i)} label={variantName(p)} />
              ))}
            </SegmentedControl>
          )}
          <Text weight="medium">
            {isMeasured(path)
              ? [duration(path), metres(path.distance), paths.length < 2 && variantName(path).toLowerCase()]
                  .filter(Boolean)
                  .join(' · ')
              : 'Расстояние не уточнено'}
          </Text>
          {narrow ? (
            <HStack gap={2} vAlign="center">
              <StackItem size="fill">
                <VStack gap={0.5}>
                  <Text weight="medium">{way[at].text}</Text>
                  {way.length > 1 && (
                    <Text type="supporting" color="secondary">
                      {floorText(way[at].level)} · шаг {at + 1} из {way.length}
                    </Text>
                  )}
                </VStack>
              </StackItem>
              {way.length > 1 && (
                <>
                  <IconButton
                    label="Предыдущий шаг"
                    size="lg"
                    isDisabled={!at}
                    icon={<Icon icon={ChevronLeft} />}
                    onClick={() => show(at - 1)}
                  />
                  <IconButton
                    label="Следующий шаг"
                    size="lg"
                    variant="primary"
                    isDisabled={at === way.length - 1}
                    icon={<Icon icon={ChevronRight} />}
                    onClick={() => show(at + 1)}
                  />
                </>
              )}
            </HStack>
          ) : (
            <List aria-label="Шаги">
              {way.map((part, i) => (
                <ListItem
                  key={part.index}
                  label={part.text}
                  startContent={
                    <span className="map-floor-tag" title={floorText(part.level)}>
                      {floor(part.level)}
                    </span>
                  }
                  isSelected={leg?.index === part.index}
                  onClick={() => show(i)}
                />
              ))}
            </List>
          )}
          {!!notes?.length && (
            <Text type="supporting" color="secondary">
              {notes.join(' ')}
            </Text>
          )}
        </>
      ) : (
        directed && <Text role="status">Путь не найден. Выберите другую точку.</Text>
      )}
      {closed}
    </VStack>
  )

  const notices = [
    !levels.length && <Banner key="empty" status="info" title="Плана этого корпуса пока нет" />,
    offline && (
      <Banner
        key="offline"
        status="warning"
        title="Нет сети"
        description="Сведения о перекрытиях могут устареть"
      />
    ),
    isMissing && (
      <Banner
        key="missing"
        status="warning"
        title="Такого места на плане нет"
        description="Попробуйте найти его по названию"
        isDismissable
        dismissLabel="Закрыть"
        onDismiss={() => setMissing(false)}
      />
    ),
  ].filter(Boolean)

  return (
    <MapView
      building={building}
      level={level}
      levels={levels}
      selected={view === 'route' ? trip?.end : view === 'search' || view === 'point' ? undefined : place}
      changeLevel={setLevel}
      onPick={(o) => choose(o, true)}
      picking={picking}
      onDismiss={() => {
        if (searching && !trip) endSearch()
        else if (!trip && place && !ranking) select(undefined)
      }}
      path={view === 'route' ? path : undefined}
      legIndex={view === 'route' ? leg?.index : undefined}
      overview={fit}
      hover={hover}
      onHover={point}
      highlights={highlights}
      marks={marks}
      panel={!view && !notices.length ? 'none' : view === 'search' ? 'full' : 'open'}
    >
      <div className="map-search" role="search" hidden={narrow && (view === 'route' || view === 'point')}>
        {searching && narrow ? (
          <IconButton
            label="Назад"
            variant="ghost"
            size="sm"
            icon={<Icon icon={ArrowLeft} size="sm" />}
            onClick={back}
          />
        ) : (
          <Icon icon={Search} size="sm" />
        )}
        <input
          ref={input}
          type="search"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          aria-label="Поиск по корпусу"
          placeholder={
            trip?.pick === 'start'
              ? 'Откуда идёте?'
              : trip?.pick === 'end'
                ? 'Куда идёте?'
                : 'Аудитория или место'
          }
          value={text}
          onFocus={() => {
            setPicking(false)
            search(true)
          }}
          onChange={(e) => {
            setText(e.target.value)
            search(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && options[0]) choose(options[0])
          }}
        />
        {(text || (searching && !narrow)) && (
          <IconButton
            label={text ? 'Очистить' : 'Закрыть поиск'}
            variant="ghost"
            size="sm"
            icon={<Icon icon={X} size="sm" />}
            onClick={() => {
              if (!text) return back()
              setText('')
              input.current?.focus()
            }}
          />
        )}
        {narrow && !searching && account}
      </div>
      <nav
        className="map-chips"
        aria-label="Корпус и категории"
        hidden={!!trip || picking || (searching && narrow)}
      >
        {buildings.length > 1 && (
          <span className="map-chip">
            <DropdownMenu
              button={{ label: building.name, variant: 'secondary', icon: <Icon icon={MapPin} size="sm" /> }}
              items={buildings.map((b) => ({ label: b.name, href: b.href }))}
            />
          </span>
        )}
        {shown.map((k) => (
          <span className="map-chip" key={k}>
            <Button
              label={groupName(building, k)}
              aria-pressed={category === k}
              variant={category === k ? 'primary' : 'secondary'}
              icon={
                category === k ? (
                  <Landmark b={building} kind={k} width={19} height={19} aria-hidden />
                ) : (
                  mark(k)
                )
              }
              onClick={() => showCategory(k)}
            />
          </span>
        ))}
        {rest.length > 0 && (
          <span className="map-chip">
            <DropdownMenu
              button={{
                label: rest.includes(category) ? groupName(building, category) : 'Ещё',
                variant: rest.includes(category) ? 'primary' : 'secondary',
              }}
              menuWidth={220}
              items={rest.map((k) => ({
                label: groupName(building, k),
                icon: mark(k),
                onClick: () => showCategory(k),
              }))}
            />
          </span>
        )}
      </nav>
      <aside className="map-side" ref={aside} aria-label="Сведения" hidden={!view && !notices.length}>
        {notices}
        {view === 'search'
          ? results
          : view === 'point'
            ? pointing
            : view === 'route'
              ? route
              : view === 'nearby'
                ? surroundings
                : view === 'place'
                  ? card
                  : view === 'category'
                    ? listing
                    : null}
      </aside>
      <Dialog isOpen={!!link} onOpenChange={() => setLink('')} width={420} padding={0}>
        <DialogHeader title="Ссылка на место" onOpenChange={() => setLink('')} />
        <VStack padding={4}>
          <TextInput
            label="Скопируйте её вручную"
            value={link}
            isReadOnly
            hasAutoFocus
            onFocus={(e) => (e.target as HTMLInputElement).select()}
          />
        </VStack>
      </Dialog>
    </MapView>
  )
}
