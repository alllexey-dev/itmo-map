import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CircleDot,
  Copy,
  MapPin,
  Navigation,
  Route,
  Search,
  X,
} from 'lucide-react'
import type { Building, MapObject } from '../model'
import {
  fields,
  floor,
  format,
  inspectable,
  placeLink,
  readPoint,
  search,
  title,
  typeName,
  visible,
} from './catalog'
import { closed, directions, nearby, type Mode, type Place } from './routes'
import MapView, { symbol } from './MapView'
import './viewer.css'

type Props = { building: Building; initialId?: string; preview?: boolean }
type Panel = 'browse' | 'detail' | 'origin' | 'nearby' | 'route'
const distance = (n: number) => (n >= 1000 ? (n / 1000).toFixed(1) + ' км' : Math.ceil(n) + ' м')
const modes = { recommended: 'Рекомендуемый', indoor: 'Без двора', stepFree: 'Без ступеней' }
const via = new Map(Object.entries({ lift: 'Лифт', stairs: 'Лестница', ramp: 'Пандус' }))
const isObject = (place?: Place): place is MapObject => !!place && 'id' in place

function Share({ url }: { url: string }) {
  const [status, set] = useState<'ready' | 'copied' | 'manual'>('ready')
  return (
    <>
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url)
            set('copied')
          } catch {
            set('manual')
          }
        }}
      >
        {status === 'copied' ? <Check /> : <Copy />}
        {status === 'copied' ? 'Скопировано' : 'Ссылка'}
      </button>
      {status === 'manual' && (
        <input aria-label="Ссылка на место" readOnly value={url} onFocus={(e) => e.target.select()} />
      )}
    </>
  )
}

function Results({
  building,
  places,
  choose,
  distances,
}: {
  building: Building
  places: MapObject[]
  choose: (o: MapObject) => void
  distances?: Map<string, number>
}) {
  const [limit, setLimit] = useState(30)
  const rooms = useMemo(
    () => new Map(building.objects.filter((o) => o.kind === 'room').map((o) => [o.id, o.name])),
    [building]
  )
  return (
    <div className="v-results">
      {places.slice(0, limit).map((o) => {
        const Icon = symbol(building, o.kind)
        const room = o.room && rooms.get(o.room)
        return (
          <button key={o.id} onClick={() => choose(o)}>
            <span className="v-symbol">
              <Icon />
            </span>
            <span className="v-grow">
              <strong>{title(building, o)}</strong>
              <small>
                {[typeName(building, o.kind), room, floor(o.level) + ' этаж'].filter(Boolean).join(' · ')}
              </small>
            </span>
            {distances && <b>{distance(distances.get(o.id)!)}</b>}
            <ChevronRight size={16} />
          </button>
        )
      })}
      {places.length > limit && <button onClick={() => setLimit(limit + 30)}>Показать ещё</button>}
    </div>
  )
}

function Catalog({
  building,
  choose,
  from,
  now,
}: {
  building: Building
  choose: (o: MapObject) => void
  from?: Place
  now: number
}) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [filters, setFilters] = useState<Record<string, string>>({})
  const matches = useMemo(() => search(building, query, kind, filters), [building, query, kind, filters])
  // Editing a search string must not trigger a new graph traversal.
  const distances = useMemo(
    () => from && nearby(building, from, building.objects.filter(inspectable), now),
    [building, from, now]
  )
  const wanted = new Set(matches)
  const ranked = distances?.filter((row) => wanted.has(row.place))
  const results = ranked ? ranked.map((row) => row.place) : matches
  const types = [...new Set(building.objects.filter(inspectable).map((o) => o.kind))]
  const bookable = building.objects.some((o) => o.booking?.confirmed)
  return (
    <>
      <label className="v-search">
        <Search />
        <input
          type="search"
          placeholder="Аудитория, место, оборудование"
          aria-label="Поиск по зданию"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="v-filters">
        <select
          aria-label="Тип объекта"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value)
            setFilters({})
          }}
        >
          <option value="">Все объекты</option>
          {bookable && <option value="@booking">С бронированием</option>}
          {types.map((k) => (
            <option value={k} key={k}>
              {typeName(building, k)}
            </option>
          ))}
        </select>
        {fields(building.types?.[kind]).map(({ key, type }) => {
          const values = [
            ...new Set(
              building.objects
                .filter((o) => o.kind === kind)
                .map((o) => o.props?.[key])
                .filter(Boolean)
            ),
          ]
          if (!values.length) return null
          return (
            <select
              key={key}
              aria-label={key}
              value={filters[key] ?? ''}
              onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
            >
              <option value="">{key}</option>
              {values
                .sort((a, b) =>
                  type === 'number' ? Number(a) - Number(b) : String(a).localeCompare(String(b))
                )
                .map((v) => (
                  <option key={v} value={v}>
                    {key}: {format(v!)}
                  </option>
                ))}
            </select>
          )
        })}
      </div>
      {ranked && (
        <p>
          По длине пути{' '}
          {ranked[0]?.start === 'nearest'
            ? 'от ближайшей точки'
            : ranked[0]?.start === 'door'
              ? 'от двери'
              : 'от старта'}
          . Только объекты с размеченным подходом.
        </p>
      )}
      <div className="v-count" role="status">
        {results.length
          ? 'Найдено: ' + results.length
          : ranked
            ? 'Нет доступных маршрутов'
            : 'Ничего не найдено'}
      </div>
      <Results
        building={building}
        places={results}
        choose={choose}
        distances={ranked && new Map(ranked.map((r) => [r.place.id, r.distance]))}
      />
    </>
  )
}

function useClock(building: Building) {
  const [now, tick] = useState(Date.now)
  const [offline, setOffline] = useState(!navigator.onLine)
  // Re-evaluate the plan only on actual closure or visibility transitions.
  const next = useMemo(() => {
    let time = Infinity
    function consider(value?: string) {
      if (!value) return
      const t = Date.parse(value)
      if (t > now && t < time) time = t
    }
    for (const e of building.edges ?? []) consider(e.until)
    for (const o of building.objects ?? []) {
      consider(o?.props?.visibleFrom)
      consider(o?.props?.visibleUntil)
    }
    return time
  }, [building, now])
  useEffect(() => {
    const update = () => {
      const current = Date.now()
      if (current >= next) tick(current)
      setOffline(!navigator.onLine)
    }
    const timer = Number.isFinite(next)
      ? window.setTimeout(() => tick(Date.now()), Math.min(next - Date.now(), 2_147_483_647))
      : undefined
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    window.addEventListener('focus', update)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
      window.removeEventListener('focus', update)
    }
  }, [next, now])
  return { now, offline }
}

export default function Viewer(props: Props) {
  return <Plan key={JSON.stringify([props.building.id, props.initialId])} {...props} />
}

function Plan({ building: source, initialId, preview }: Props) {
  const { now, offline } = useClock(source)
  const building = useMemo(
    () => ({
      ...source,
      objects: (source.objects ?? []).filter((o) => visible(o, now)),
    }),
    [source, now]
  )
  const levels = useMemo(
    () => [...new Set(building.objects.map((o) => o.level))].sort((a, b) => b - a),
    [building]
  )
  const initial = initialId
    ? building.objects.find((o) => o.id === initialId)
    : !preview
      ? readPoint(location.search, levels)
      : undefined
  const [level, setLevel] = useState(initial?.level ?? levels.find((l) => l === 0) ?? levels[0] ?? 0)
  const [selected, select] = useState<Place | undefined>(initial)
  const [missing, setMissing] = useState(!!initialId && !initial)
  const [panel, show] = useState<Panel>(initial ? 'detail' : 'browse')
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const [picking, setPicking] = useState(false)
  const [start, setStart] = useState<Place>()
  const [mode, setMode] = useState<Mode>('recommended')
  const sidebar = useRef<HTMLElement>(null)
  const routing = panel === 'route'
  const route = useMemo(
    () => (routing && start && selected ? directions(building, start, selected, now) : undefined),
    [routing, building, start, selected, now]
  )
  const path = route?.paths.find((p) => p.modes.includes(mode))
  const entrance = building.objects.find((o) => o.kind === 'entrance')
  const room = isObject(selected) ? building.objects.find((o) => o.id === selected.room) : undefined
  const children =
    isObject(selected) && selected.kind === 'room'
      ? building.objects
          .filter((o) => o.room === selected.id && inspectable(o))
          .sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true }))
      : []
  const closures = useMemo(
    () => [
      ...new Set(
        (building.edges ?? [])
          .filter((edge) => closed(edge, now))
          .map(
            (e) =>
              (e.reason || 'Проход закрыт') +
              (Number.isFinite(Date.parse(e.until!)) ? ' до ' + new Date(e.until!).toLocaleString('ru') : '')
          )
      ),
    ],
    [building, now]
  )
  useEffect(() => {
    sidebar.current?.scrollTo(0, 0)
    if (panel !== 'browse') sidebar.current?.querySelector('h2')?.focus({ preventScroll: true })
  }, [panel, selected])
  useEffect(() => {
    if (isObject(selected) && !building.objects.includes(selected)) {
      select(undefined)
      setMissing(true)
      show('browse')
    }
    if (isObject(start) && !building.objects.includes(start)) {
      setStart(undefined)
      if (routing) show('origin')
    }
  }, [building, selected, start, routing])

  function browse() {
    show('browse')
    select(undefined)
    setPicking(false)
  }
  function detail(place: Place) {
    show('detail')
    select(place)
    setLevel(place.level)
    setPicking(false)
    setMissing(false)
  }
  function navigate(from: Place, to: Place) {
    setStart(from)
    select(to)
    setLevel(from.level)
    show('route')
    setMode('recommended')
    setPicking(false)
  }
  function choose(place: Place) {
    if (panel === 'origin' && selected) navigate(place, selected)
    else if (panel === 'nearby' && start) navigate(start, place)
    else detail(place)
  }
  function back() {
    setPicking(false)
    if (panel === 'detail') browse()
    else if (panel === 'nearby' && start) detail(start)
    else if (selected) detail(selected)
    else browse()
  }
  const link = selected && placeLink(location.origin, building, selected)
  return (
    <div
      className={'viewer' + (dark ? ' viewer-dark' : '')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') picking ? setPicking(false) : back()
      }}
    >
      <aside ref={sidebar} className="v-panel" aria-label="Объекты и маршруты">
        <div className="v-bar">
          {panel !== 'browse' && (
            <button onClick={back} aria-label="Назад">
              <ArrowLeft />
            </button>
          )}
          <h2 tabIndex={-1}>
            {
              {
                browse: 'Поиск по зданию',
                origin: 'Откуда идём?',
                nearby: 'Рядом по пути',
                route: 'Маршрут',
                detail: selected && title(building, selected),
              }[panel]
            }
          </h2>
          {panel !== 'browse' && panel !== 'detail' && (
            <button onClick={browse} aria-label="Закрыть">
              <X />
            </button>
          )}
        </div>
        {!levels.length && (
          <p role="status" className="v-note">
            В этом здании пока нет доступных планов.
          </p>
        )}
        {offline && <p className="v-note">Нет сети. Сведения о перекрытиях могут устареть.</p>}
        {missing && (
          <p role="status" className="v-note">
            Объект не найден на этом плане. Попробуйте поиск.
          </p>
        )}
        {panel === 'detail' && selected && (
          <>
            <p>
              {isObject(selected)
                ? typeName(building, selected.kind)
                : selected.x.toFixed(2) + ', ' + selected.y.toFixed(2) + ' м'}
              {' · '}
              {floor(selected.level)} этаж
            </p>
            <div className="v-actions">
              <button
                className="v-primary"
                onClick={() => (entrance ? navigate(entrance, selected) : show('origin'))}
              >
                <Navigation />
                Маршрут
              </button>
              <button
                onClick={() => {
                  setStart(selected)
                  show('nearby')
                }}
              >
                <Route />
                Рядом
              </button>
              {!preview && link && <Share url={link} key={link} />}
            </div>
            {room && (
              <button className="v-parent" onClick={() => detail(room)}>
                <MapPin />
                {title(building, room)}
                <ChevronRight />
              </button>
            )}
            {isObject(selected) && (
              <>
                {selected.booking?.confirmed && (
                  <p>
                    {building.id === 'demo' || preview
                      ? 'Демонстрационное место. Бронирование отключено.'
                      : 'Бронирование и проверка свободного времени — в приложении.'}
                  </p>
                )}
                {selected.props?.description && <p>{selected.props.description}</p>}
                {fields(building.types?.[selected.kind]).map(({ key }) => {
                  const value = selected.props?.[key]
                  return (
                    value && (
                      <div className="v-field" key={key}>
                        <span>{key}</span>
                        <b>{format(value)}</b>
                      </div>
                    )
                  )
                })}
                {!!children.length && (
                  <>
                    <div className="v-count">В помещении: {children.length}</div>
                    <Results building={building} choose={detail} places={children} />
                  </>
                )}
              </>
            )}
          </>
        )}
        {(panel === 'browse' || panel === 'origin' || panel === 'nearby') && (
          <>
            {panel === 'origin' && selected && <p>До: {title(building, selected)}</p>}
            {panel === 'nearby' && start && <p>От: {title(building, start)}</p>}
            {panel !== 'nearby' && (
              <button className="v-pick" aria-pressed={picking} onClick={() => setPicking(!picking)}>
                <CircleDot />
                {picking ? 'Коснитесь плана · Отменить' : 'Выбрать точку на плане'}
              </button>
            )}
            <Catalog
              key={panel}
              building={building}
              choose={choose}
              from={panel === 'nearby' ? start : undefined}
              now={now}
            />
          </>
        )}
        {route && start && selected && (
          <>
            <div className="v-junction">
              <button onClick={() => show('origin')}>
                <CircleDot />
                {title(building, start)}
                <small>Изменить</small>
              </button>
              <button onClick={() => detail(selected)}>
                <MapPin />
                {title(building, selected)}
                <ChevronRight />
              </button>
            </div>
            <div className="v-paths">
              {route.paths.map((p) => (
                <button
                  key={p.modes[0]}
                  aria-pressed={path === p}
                  onClick={() => {
                    setMode(p.modes.includes('stepFree') ? 'stepFree' : p.modes[0])
                    setLevel(start.level)
                  }}
                >
                  <strong>{p.modes.map((m) => modes[m]).join(' · ')}</strong>
                  <small>
                    {p.edges.some((e) => !e.distance)
                      ? 'Расстояние не уточнено'
                      : distance(p.distance) + ' по плану'}
                    {p.edges.some((e) => e.kind === 'yard') && ' · через двор'}
                    {p.edges.some((e) => e.kind === 'stairs') && ' · лестница'}
                    {p.edges.some((e) => e.kind === 'lift') && ' · лифт'}
                    {p.distance > 0 &&
                    p.edges.every((e) => e.distance > 0) &&
                    route.start !== 'nearest' &&
                    route.end !== 'nearest'
                      ? ' · около ' + Math.ceil(p.distance / 70) + ' мин пешком'
                      : ''}
                  </small>
                </button>
              ))}
            </div>
            {!path && (
              <p role="status" className="v-note">
                Нет доступного маршрута. Измените точку отправления.
              </p>
            )}
            {path && !route.paths.some((p) => p.modes.includes('stepFree')) && (
              <p>Путь без ступеней не подтверждён.</p>
            )}
            {path && route.start !== 'exact' && (
              <p className="v-note">
                Начало пути —{' '}
                {route.start === 'door' ? 'у двери помещения' : 'в ближайшей точке сети на этаже старта'}.
                Подход не проверен.
              </p>
            )}
            {path && route.end !== 'exact' && (
              <p className="v-note">
                {route.end === 'door'
                  ? 'Путь только до двери. Внутри помещения ориентируйтесь по плану.'
                  : 'Только до ближайшей доступной точки на нужном этаже. Последний участок не проверен.'}
              </p>
            )}
            {path && (
              <div className="v-steps">
                <button onClick={() => setLevel(start.level)}>Старт · {floor(start.level)} этаж</button>
                {path.edges.map((edge, i) => {
                  const a = path.nodes[i],
                    b = path.nodes[i + 1]
                  return (
                    a.level !== b.level && (
                      <button key={i} onClick={() => setLevel(b.level)}>
                        {via.get(edge.kind)}
                        <ArrowRight />
                        {floor(b.level)} этаж
                      </button>
                    )
                  )
                })}
                <button onClick={() => setLevel(selected.level)}>Финиш · {floor(selected.level)} этаж</button>
              </div>
            )}
          </>
        )}
        {!!closures.length && (
          <details open={routing}>
            <summary>Перекрытия</summary>
            {closures.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </details>
        )}
        <footer>Неофициальный план{building.source && ' · ИТМО, корпус ' + building.source}</footer>
      </aside>
      <MapView
        building={building}
        level={level}
        levels={levels}
        selected={selected}
        path={path}
        changeLevel={(l) => {
          if (panel === 'detail') browse()
          setLevel(l)
        }}
        onPick={choose}
        picking={picking}
        dark={dark}
        toggle={() => setDark(!dark)}
      />
    </div>
  )
}
