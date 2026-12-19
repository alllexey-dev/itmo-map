import { useState } from 'react'

export function NumberField({
  name,
  value,
  onChange,
  min = -1e5,
  max = 1e5,
}: {
  name: string
  value: number
  onChange: (n: number) => void
  min?: number
  max?: number
}) {
  const [draft, set] = useState<string>()
  return (
    <label>
      {name}
      <input
        type="number"
        step="any"
        min={min}
        max={max}
        value={draft ?? +value.toFixed(4)}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={(e) => {
          const n = e.target.valueAsNumber
          if (e.target.validity.valid && Number.isFinite(n) && draft !== undefined && n !== value) onChange(n)
          set(undefined)
        }}
      />
    </label>
  )
}

export function When({
  name,
  value,
  onChange,
}: {
  name: string
  value?: string
  onChange: (v: string) => void
}) {
  const date = value && new Date(value)
  const local =
    date && Number.isFinite(date.getTime())
      ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
      : ''
  return (
    <label>
      {name} (местное время)
      <input
        type="datetime-local"
        value={local}
        onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : '')}
      />
    </label>
  )
}

export function Pick<T extends { id: string }>({
  items,
  current,
  name,
  empty,
  describe,
  choose,
}: {
  items: T[]
  current?: string
  name: string
  empty: string
  describe: (item: T, index: number) => string
  choose: (value: string) => void
}) {
  const [query, search] = useState('')
  const [limit, setLimit] = useState(100)
  const term = query.trim().toLowerCase()
  const options = []
  let more = false
  for (const [i, item] of items.entries()) {
    if (item.id !== current && options.length >= limit) {
      more = true
      continue
    }
    const text = describe(item, i)
    if (item.id !== current && term && !(text + ' ' + item.id).toLowerCase().includes(term)) continue
    options.push(
      <option key={item.id} value={item.id}>
        {text}
      </option>
    )
  }
  return (
    <>
      {items.length > 100 && (
        <input
          type="search"
          aria-label={'Поиск: ' + name}
          placeholder="Фильтр по названию или ID"
          value={query}
          onChange={(e) => {
            search(e.target.value)
            setLimit(100)
          }}
        />
      )}
      <select aria-label={name} value={current || ''} onChange={(e) => choose(e.target.value)}>
        <option value="">{empty}</option>
        {options}
      </select>
      {more && (
        <button type="button" onClick={() => setLimit(limit + 100)}>
          Показать ещё
        </button>
      )}
    </>
  )
}
