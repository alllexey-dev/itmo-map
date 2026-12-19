import { useState } from 'react'
import {
  Armchair,
  Box,
  DoorOpen,
  Download,
  FoldHorizontal,
  LayoutGrid,
  Layers3,
  Pencil,
  RectangleHorizontal,
  Search,
  SquareDashed,
  Upload,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import type { Building, Kind, MapObject as Item, Point } from '../model'
import { symbol } from '../viewer/MapView'
import { instances, exportJSON, label, makeTemplate, presets, readLibrary, resizeTemplate } from './library'
import { NumberField } from './Fields'

const tools: Record<string, LucideIcon> = {
  desk: RectangleHorizontal,
  seat: UserRound,
  chair: Armchair,
  room: SquareDashed,
  corridor: FoldHorizontal,
  wall: Pencil,
  door: DoorOpen,
}
const split = (s: string) =>
  s
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
const symbols = {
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

function KindEditor({ b, save }: { b: Building; save: (b: Building) => void }) {
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const kind = b.types[key]
  return (
    <details>
      <summary>Настроить типы</summary>
      <select
        aria-label="Настроить тип"
        value={key}
        onChange={(e) => {
          setKey(e.target.value)
          setError('')
        }}
      >
        <option value="">Новый тип</option>
        {Object.entries(b.types).map(([k, t]) => (
          <option key={k} value={k}>
            {t.name}
          </option>
        ))}
      </select>
      <form
        key={key}
        onSubmit={(e) => {
          e.preventDefault()
          const fd = new FormData(e.currentTarget)
          const val = (field: string) => String(fd.get(field) || '').trim()
          const id = val('id')
          if (!key && (Object.hasOwn(b.types, id) || id in presets)) return setError('Код уже используется')
          const def: Kind = {
            name: val('name'),
            icon: val('icon'),
            color: val('color'),
            aliases: split(val('aliases')),
            fields: split(val('fields')),
          }
          const names = def.fields!.map((f) => f.split(':')[0])
          if (
            !def.name ||
            def.fields!.some((f) => !/^[\p{L}\p{N} _-]+(?::(?:boolean|string|number))?$/u.test(f)) ||
            new Set(names).size !== names.length ||
            names.some(
              (n) =>
                n in {} ||
                n.startsWith('template') ||
                ['visibleFrom', 'visibleUntil', 'connects', 'aliases', 'side'].includes(n)
            )
          )
            return setError('Проверьте название и уникальность полей')
          save({ ...b, types: { ...b.types, [id]: def } })
          setKey(id)
          setError('')
        }}
      >
        <label>
          Код
          <input
            required
            name="id"
            readOnly={!!key}
            defaultValue={key}
            pattern="[a-z][a-z0-9_]{0,40}"
            placeholder="projector"
          />
        </label>
        <label>
          Название
          <input required name="name" defaultValue={kind?.name} />
        </label>
        <div className="ed-pair">
          <label>
            Знак
            <select name="icon" defaultValue={kind?.icon || 'info'}>
              {Object.entries(symbols).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Цвет
            <input name="color" type="color" defaultValue={kind?.color || '#436bd9'} />
          </label>
        </div>
        <label>
          Синонимы
          <input name="aliases" defaultValue={kind?.aliases?.join(', ')} />
        </label>
        <label>
          Поля через запятую
          <input name="fields" defaultValue={kind?.fields?.join(', ')} placeholder="Модель, Цена:number" />
        </label>
        <p>Тип после двоеточия: number, boolean или string (по умолчанию).</p>
        {error && <p className="ed-warn">{error}</p>}
        <button className="ed-primary" type="submit">
          {key ? 'Обновить тип' : 'Создать тип'}
        </button>
      </form>
    </details>
  )
}

interface Props {
  b: Building
  level: number
  tool: string
  choose: (k: string) => void
  select: (o: Item) => void
  ids: string[]
  save: (b: Building) => void
  admin?: boolean
}
export function Palette({ b, level, tool, choose, select, ids, save, admin }: Props) {
  const [query, search] = useState('')
  const [list, setList] = useState(false)
  const [editing, setEditing] = useState('')
  const filter = (s: string) => s.toLowerCase().includes(query.trim().toLowerCase())
  const groups: [string, string[]][] = [
    ['Мебель', ['desk', 'seat', 'chair']],
    ['Оборудование', ['socket', 'cooler', 'aid', ...Object.keys(b.types).filter((k) => !(k in presets))]],
    ['План', ['room', 'corridor', 'wall', 'door', 'stairs', 'lift', 'entrance']],
  ]
  const [limit, setLimit] = useState(100)
  const items = !list
    ? []
    : b.objects.filter(
        (o) =>
          o.level === level &&
          (!query || filter([label(b, o.kind), o.name, o.id, ...Object.values(o.props || {})].join(' ')))
      )
  return (
    <>
      <section>
        <div className="ed-tabs">
          <button aria-pressed={!list} onClick={() => setList(false)}>
            <LayoutGrid />
            Библиотека
          </button>
          <button aria-pressed={list} onClick={() => setList(true)}>
            <Layers3 />
            Слои
          </button>
        </div>
        <div className="ed-find">
          <Search />
          <input
            placeholder={list ? 'Объект или ID' : 'Найти тип'}
            type="search"
            value={query}
            onChange={(e) => {
              setLimit(100)
              search(e.target.value)
            }}
          />
        </div>
        {list
          ? items.slice(0, limit).map((o) => (
              <button
                key={o.id}
                aria-pressed={ids.includes(o.id)}
                className="ed-row"
                onClick={() => select(o)}
              >
                {label(b, o.kind)} <span>{o.name || o.id.slice(0, 6)}</span>
              </button>
            ))
          : groups.map(([group, keys]) => {
              const filtered = keys.filter((k) =>
                filter([label(b, k), ...(b.types[k]?.aliases || [])].join(' '))
              )
              if (!filtered.length) return null
              return (
                <div key={group}>
                  <h4>{group}</h4>
                  <div className="ed-grid">
                    {filtered.map((k) => {
                      const Icon = tools[k] || symbol(b, k)
                      return (
                        <button key={k} aria-pressed={tool === k} onClick={() => choose(k)}>
                          <Icon style={{ color: b.types[k]?.color }} />
                          {k === 'room' ? 'Комната' : label(b, k)}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
        {items.length > limit && (
          <button onClick={() => setLimit(limit + 100)}>
            Ещё · {limit} из {items.length}
          </button>
        )}
      </section>
      {!list && (
        <section>
          <h4>Шаблоны</h4>
          {!Object.keys(b.templates || {}).length && (
            <p>Выделите мебель и выберите «В шаблоны» в инспекторе.</p>
          )}
          {Object.entries(b.templates || {}).map(([k, t]) => (
            <div key={k}>
              <div className="ed-flex">
                <button className="ed-wide" aria-pressed={tool === k} onClick={() => choose(k)}>
                  <Box />
                  {t.name}
                </button>
                {t.objects.length > 0 && (
                  <button title="Размеры шаблона" onClick={() => setEditing(editing === k ? '' : k)}>
                    <Pencil />
                  </button>
                )}
                <button
                  title="Экспорт шаблона"
                  onClick={() => exportJSON({ format: 'studio/templates-1', templates: [t] }, 'template')}
                >
                  <Download />
                </button>
              </div>
              {editing === k && <Resize key={t.version} b={b} id={k} save={save} />}
            </div>
          ))}
          {admin && <KindEditor b={b} save={save} />}
        </section>
      )}
    </>
  )
}

function Resize({ b, id, save }: { b: Building; id: string; save: (b: Building) => void }) {
  const items = b.templates![id].objects
  const [part, setPart] = useState(items[0].id)
  const o = items.find((v) => v.id === part) || items[0]
  const [w, setW] = useState(o.w || 0.6),
    [h, setH] = useState(o.h || 0.6)
  const affected = instances(b, id, o.id),
    total = b.objects.filter((v) => v.props?.templateId === id && v.props.templateKey === o.id).length
  return (
    <>
      {items.length > 1 && (
        <label>
          Элемент шаблона
          <select
            value={o.id}
            onChange={(e) => {
              const item = items.find((v) => v.id === e.target.value)!
              setPart(item.id)
              setW(item.w || 0.6)
              setH(item.h || 0.6)
            }}
          >
            {items.map((item, i) => (
              <option key={item.id} value={item.id}>
                {i + 1} · {label(b, item.kind)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="ed-pair">
        <NumberField name="Ширина" value={w} onChange={setW} min={0.01} />
        <NumberField name="Глубина" value={h} onChange={setH} min={0.01} />
      </div>
      <p>
        Изменятся {affected.length} из {total}: {affected.map((o) => o.name || o.id.slice(0, 6)).join(', ')}.
        Закреплённые версии и ручные правки останутся.
      </p>
      <button onClick={() => save(resizeTemplate(b, id, w, h, o.id))}>Применить размеры</button>
    </>
  )
}

export function Transfer({
  b,
  items,
  level,
  center,
  save,
}: {
  b: Building
  items: Item[]
  level: number
  center: () => Point
  save: (b: Building) => void
}) {
  const [error, setError] = useState('')
  return (
    <section>
      <details>
        <summary>Перенос расстановки</summary>
        <p>JSON без номеров, бронирований и исходных ID. Вставка в центре экрана.</p>
        <button
          disabled={!items.length}
          onClick={() =>
            exportJSON({ format: 'studio/layout-1', objects: makeTemplate('', items).objects }, 'layout')
          }
        >
          <Download />
          Экспорт выделения
        </button>
        <button
          disabled={!Object.keys(b.templates || {}).length}
          onClick={() =>
            exportJSON(
              { format: 'studio/templates-1', templates: Object.values(b.templates || {}) },
              'templates'
            )
          }
        >
          <Download />
          Все шаблоны
        </button>
        <label className="ed-upload">
          <Upload />
          Импорт JSON
          <input
            type="file"
            accept=".json"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (!file) return
              e.target.value = ''
              try {
                if (file.size > 2_000_000) throw Error('Файл больше 2 МБ')
                save(readLibrary(await file.text(), b, level, center()))
                setError('')
              } catch (e) {
                setError(e instanceof Error ? e.message : 'Не удалось загрузить файл')
              }
            }}
          />
        </label>
        {error && <p className="ed-warn">{error}</p>}
      </details>
    </section>
  )
}
