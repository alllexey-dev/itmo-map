import { useState } from 'react'
import { Check, Link2Off } from 'lucide-react'
import type { Building, MapObject as Item } from '../model'

const targets = Array.from({ length: 14 }, (_, i) => i + 1)
const number = (n: number) => String(n).padStart(2, '0')

export function Roster({
  b,
  level,
  ids,
  select,
}: {
  b: Building
  level: number
  ids: string[]
  select: (o: Item) => void
}) {
  const seats = b.objects
    .filter((o) => o.level === level && o.kind === 'seat')
    .sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true }))
  const rooms = new Map(b.objects.filter((o) => o.kind === 'room').map((o) => [o.id, o.name]))
  const missing = targets.filter(
    (n) =>
      !b.objects.some((o) => o.booking?.category === 1262 && o.booking.target === n && o.booking.confirmed)
  )
  return (
    <section>
      <h3>Места · {seats.length}</h3>
      <p>Выберите строку или место на плане. Декоративные стулья не входят в реестр.</p>
      {seats.map((o) => (
        <button key={o.id} aria-pressed={ids.includes(o.id)} className="ed-row" onClick={() => select(o)}>
          <b>{o.name || '?'}</b>
          <span>{rooms.get(o.room || '') || 'Вне комнаты'}</span>
          {o.booking?.confirmed ? (
            <>
              <Check size={14} />
              {number(o.booking.target)}
            </>
          ) : (
            <Link2Off size={14} />
          )}
        </button>
      ))}
      {b.id === 'demo' && (
        <p>
          Демо · 1262
          <br />
          {missing.length ? 'Не привязаны: ' + missing.map(number).join(', ') : 'Все цели привязаны'}
        </p>
      )}
    </section>
  )
}

export function Binding({
  b,
  item,
  edit,
}: {
  b: Building
  item: Item
  edit: (patch: Partial<Item>) => void
}) {
  const current = item.booking
  const demo = b.id === 'demo'
  const [category, setCategory] = useState(String(current?.category ?? (demo ? 1262 : '')))
  const [target, setTarget] = useState(current?.target.toString() ?? '')
  const suggestion = demo && targets.includes(+item.name) ? item.name : ''
  const valid =
    Number.isSafeInteger(+category) &&
    +category > 0 &&
    Number.isSafeInteger(+target) &&
    +target > 0 &&
    (!demo || targets.includes(+target))
  const duplicate = b.objects.some((o) => o.id !== item.id && o.booking?.target === +target)
  const confirmed =
    current?.confirmed && String(current.category) === category && String(current.target) === target
  return (
    <section>
      <h4>Бронирование · {demo ? 'Демо' : 'MyITMO'}</h4>
      <div className="ed-pair">
        <label>
          Категория
          <input
            type="number"
            disabled={demo}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
        </label>
        <label>
          ID места
          {demo ? (
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Не выбрано</option>
              {targets.map((n) => (
                <option key={n} value={n}>
                  {number(n)}
                </option>
              ))}
            </select>
          ) : (
            <input type="number" value={target} onChange={(e) => setTarget(e.target.value)} />
          )}
        </label>
      </div>
      {suggestion && +suggestion !== +target && (
        <button onClick={() => setTarget(String(+suggestion))}>По номеру: {number(+suggestion)}</button>
      )}
      {duplicate && <p className="ed-warn">Эта цель уже привязана</p>}
      {current && !confirmed && (
        <p>
          Сейчас: {current.category} / {current.target}
          {current.confirmed ? '' : ' · требуется проверка'}
        </p>
      )}
      <button
        className="ed-primary"
        disabled={!!confirmed || duplicate || !valid || !item.name.trim() || !item.room}
        onClick={() => {
          if (confirm(`Подтверждаете привязку места ${item.name} к цели ${category} / ${target}?`))
            edit({ booking: { category: +category, target: +target, confirmed: true } })
        }}
      >
        {confirmed ? 'Привязка подтверждена' : 'Подтвердить привязку'}
      </button>
      {current && (
        <button
          onClick={() => {
            edit({ booking: undefined })
            setTarget('')
          }}
        >
          Отвязать
        </button>
      )}
    </section>
  )
}
