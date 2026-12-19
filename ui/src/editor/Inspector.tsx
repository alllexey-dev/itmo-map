import { useState } from 'react'
import {
  AlignHorizontalJustifyCenter,
  AlignVerticalJustifyCenter,
  Copy,
  RotateCw,
  Trash2,
} from 'lucide-react'
import type { Building, MapObject as Item, Point } from '../model'
import {
  align,
  attach,
  descendants,
  distance,
  heading,
  nearestWall,
  outline,
  plus,
  rotate,
  structural,
  transform,
  update,
  zero,
} from './geometry'
import { label } from './library'
import { NumberField, When, Pick } from './Fields'
import { Binding } from './Roster'

interface Props {
  b: Building
  items: Item[]
  save: (b: Building) => void
  remove: () => void
  duplicate: (dx?: number, dy?: number, count?: number) => void
  template: () => void
}

function Properties({ b, item, edit }: { b: Building; item: Item; edit: (patch: Partial<Item>) => void }) {
  const block = descendants(b.objects, [item.id])
  const peers = b.objects.filter((o) => o.level === item.level && !block.has(o.id))
  const rooms = peers.filter((o) => o.kind === 'room')
  const anchor = item.anchor
  const parent = peers.find((o) => o.id === anchor?.id)
  const props = item.props || {}
  const fields = b.types[item.kind]?.fields || []
  function prop(k: string, v: string) {
    const changed = { ...props, [k]: v }
    if (!v) delete changed[k]
    edit({ props: changed })
  }
  function reanchor(target: Item, kind: 'corner' | 'parent' | 'wall', vertex = 0) {
    edit(attach(item, target, kind, vertex))
  }
  function vertex(i: number, p: Point) {
    const polygon = outline(item).map((v, n) => (i === n ? p : v))
    edit({ polygon })
  }
  const describe = (o: Item) => label(b, o.kind) + ' ' + (o.name || o.id.slice(0, 6))
  const side = item.kind === 'seat'
  return (
    <>
      <section>
        <label>
          {side ? 'Номер места' : 'Название'}
          <input
            value={item.name}
            onChange={(e) =>
              edit({
                name: e.target.value,
                booking: item.booking ? { ...item.booking, confirmed: false } : undefined,
              })
            }
          />
        </label>
        {side &&
          b.objects.some(
            (o) => o !== item && o.kind === 'seat' && o.name && o.name === item.name && o.room === item.room
          ) && <p className="ed-warn">Номер уже занят</p>}
        {item.kind === 'room' && (
          <label>
            Подпись
            <input value={props.title || ''} onChange={(e) => prop('title', e.target.value)} />
          </label>
        )}
        {!structural(item) && (
          <div className="ed-pick">
            Помещение
            <Pick
              items={rooms}
              current={item.room}
              name="Помещение"
              empty="Не указано"
              describe={describe}
              choose={(room) => edit({ room: room || undefined })}
            />
          </div>
        )}
        {side && (
          <label>
            Стул
            <select value={props.side || 'left'} onChange={(e) => prop('side', e.target.value)}>
              <option value="left">Слева</option>
              <option value="right">Справа</option>
            </select>
          </label>
        )}
        {item.kind === 'door' && (
          <label>
            Открывание
            <select value={props.swing || ''} onChange={(e) => prop('swing', e.target.value)}>
              <option value="">Не задано</option>
              <option value="left">Влево</option>
              <option value="right">Вправо</option>
            </select>
          </label>
        )}
        {(item.kind === 'wall' || item.kind === 'door') && (
          <details>
            <summary>Смежные помещения</summary>
            {rooms.map((room) => {
              const connects = (props.connects || '').split(',').filter(Boolean)
              return (
                <label key={room.id}>
                  <input
                    type="checkbox"
                    checked={connects.includes(room.id)}
                    onChange={(e) =>
                      prop(
                        'connects',
                        (e.target.checked
                          ? [...connects, room.id]
                          : connects.filter((id) => id !== room.id)
                        ).join(',')
                      )
                    }
                  />
                  {room.name || room.id.slice(0, 6)}
                </label>
              )
            })}
          </details>
        )}
        {fields.map((field) => {
          const [key, type] = field.split(':')
          return (
            <label key={key}>
              {key}
              {type === 'boolean' ? (
                <select value={props[key] || ''} onChange={(e) => prop(key, e.target.value)}>
                  <option value="">Не задано</option>
                  <option value="true">Да</option>
                  <option value="false">Нет</option>
                </select>
              ) : (
                <input
                  type={type === 'number' ? 'number' : 'text'}
                  value={props[key] || ''}
                  onChange={(e) => prop(key, e.target.value)}
                />
              )}
            </label>
          )
        })}
      </section>
      {side && <Binding b={b} item={item} edit={edit} />}
      <section>
        <h4>Координаты · м</h4>
        <div className="ed-pair">
          {(['x', 'y'] as const).map((axis) => (
            <NumberField
              key={axis}
              name={axis.toUpperCase()}
              value={item[axis]}
              onChange={(n) =>
                edit(
                  transform(b.objects, [item.id], { ...zero, [axis]: n - item[axis] }).find(
                    (o) => o.id === item.id
                  )!
                )
              }
            />
          ))}
          {!item.polygon?.length &&
            (['w', 'h'] as const).map((axis) => (
              <NumberField
                key={axis}
                name={axis === 'w' ? 'Ширина' : 'Глубина'}
                min={0.01}
                value={item[axis] || 0.6}
                onChange={(v) => edit({ [axis]: v })}
              />
            ))}
        </div>
        {item.kind !== 'door' && (
          <NumberField
            name="Угол, °"
            value={item.angle || 0}
            onChange={(n) => {
              const turn = n - (item.angle || 0)
              edit({ angle: n, polygon: item.polygon?.map((p) => rotate(p, turn, item)) })
            }}
          />
        )}
        {item.polygon?.length && (
          <details>
            <summary>Контур · {item.polygon.length} точек</summary>
            {item.polygon.map((p, i) => (
              <div className="ed-flex" key={i}>
                <div className="ed-pair">
                  <NumberField name={'X' + (i + 1)} value={p.x} onChange={(x) => vertex(i, { x, y: p.y })} />
                  <NumberField name={'Y' + (i + 1)} value={p.y} onChange={(y) => vertex(i, { y, x: p.x })} />
                </div>
                {item.kind !== 'wall' && (
                  <>
                    <button
                      title="Добавить вершину"
                      onClick={() => {
                        const polygon = [...item.polygon!],
                          q = polygon[(i + 1) % polygon.length]
                        polygon.splice(i + 1, 0, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })
                        edit({ polygon })
                      }}
                    >
                      +
                    </button>
                    <button
                      title="Удалить вершину"
                      disabled={item.polygon!.length <= 3}
                      onClick={() => edit({ polygon: item.polygon!.filter((_, j) => i !== j) })}
                    >
                      −
                    </button>
                  </>
                )}
              </div>
            ))}
            {item.kind === 'room' && (
              <button
                onClick={() => {
                  const points = outline(item)
                  const longest = points
                    .map((a, i) => ({ a, b: points[(i + 1) % points.length] }))
                    .sort((a, b) => distance(b.a, b.b) - distance(a.a, a.b))[0]
                  edit({ angle: heading(longest.a, longest.b) })
                }}
              >
                Ось по длинной стене
              </button>
            )}
          </details>
        )}
      </section>
      {!structural(item) && (
        <section>
          <h4>Физическая привязка</h4>
          <Pick
            items={item.kind === 'door' ? peers.filter((o) => o.kind === 'wall') : peers}
            name="Физическая привязка"
            empty="Свободно"
            current={parent?.id}
            describe={describe}
            choose={(id) => {
              const next = peers.find((o) => o.id === id)
              if (!next) edit({ anchor: undefined })
              else reanchor(next, next.kind === 'wall' ? 'wall' : 'parent')
            }}
          />
          {anchor?.kind === 'corner' && anchor.x < 0 && (
            <p className="ed-warn">Вершина удалена. Выберите другую точку.</p>
          )}
          {anchor && !parent && (
            <button className="ed-warn" onClick={() => edit({ anchor: undefined })}>
              Потеряна · отвязать
            </button>
          )}
          {item.kind === 'door' && !parent && (
            <button
              onClick={() => {
                const next = nearestWall(peers, item)
                if (next) edit(next)
                else alert('Переместите дверь ближе к стене')
              }}
            >
              К ближайшей стене
            </button>
          )}
          {parent && anchor && (
            <>
              {item.kind !== 'door' && (
                <label>
                  Режим
                  <select
                    value={anchor.kind}
                    onChange={(e) => reanchor(parent, e.target.value as typeof anchor.kind)}
                  >
                    <option value="parent">За объектом</option>
                    {parent.kind === 'wall' && <option value="wall">Вдоль стены</option>}
                    <option value="corner">Вершина</option>
                  </select>
                </label>
              )}
              {anchor.kind === 'corner' ? (
                <label>
                  Вершина
                  <select
                    value={anchor.x}
                    onChange={(e) => reanchor(parent, 'corner', Number(e.target.value))}
                  >
                    {outline(parent).map((_, i) => (
                      <option key={i} value={i}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                anchor.kind === 'wall' && (
                  <NumberField
                    name="От начала стены, м"
                    min={0}
                    value={anchor.x}
                    onChange={(x) => {
                      const [a, c] = outline(parent)
                      edit(plus(a, rotate({ x, y: anchor.y }, heading(a, c))))
                    }}
                  />
                )
              )}
            </>
          )}
        </section>
      )}
      {props.templateId && (
        <section>
          <h4>
            {b.templates?.[props.templateId]?.name} · v{props.templateVersion}
          </h4>
          <label>
            <input
              type="checkbox"
              checked={props.templatePinned === 'true'}
              onChange={(e) => prop('templatePinned', String(e.target.checked))}
            />
            Закрепить версию
          </label>
          {props.templateOverride === 'true' && <p>Размер изменён вручную</p>}
          <button
            onClick={() =>
              edit({
                props: Object.fromEntries(Object.entries(props).filter(([k]) => !k.startsWith('template'))),
              })
            }
          >
            Отделить
          </button>
        </section>
      )}
      <section>
        <details>
          <summary>Поиск и видимость</summary>
          <label>
            Синонимы через запятую
            <input value={props.aliases || ''} onChange={(e) => prop('aliases', e.target.value)} />
          </label>
          <When name="Показывать с" value={props.visibleFrom} onChange={(v) => prop('visibleFrom', v)} />
          <When name="Показывать до" value={props.visibleUntil} onChange={(v) => prop('visibleUntil', v)} />
          <label>
            Проверено
            <input
              type="date"
              value={props.checked || ''}
              onChange={(e) => prop('checked', e.target.value)}
            />
          </label>
          {item.kind === 'room' && (
            <label>
              ИСУ
              <input value={item.isu || ''} onChange={(e) => edit({ isu: e.target.value })} />
            </label>
          )}
          <p>ID: {item.id}</p>
        </details>
      </section>
    </>
  )
}

export function Inspector({ b, items, save, remove, duplicate, template }: Props) {
  const [offset, setOffset] = useState({ x: 1.75, y: 0 })
  const [count, setCount] = useState(2)
  const ids = items.map((o) => o.id)
  const single = items.length === 1 ? items[0] : undefined
  const apply = (objects: Item[]) => save({ ...b, objects })
  function edit(patch: Partial<Item>) {
    apply(
      update(
        b.objects,
        items.map((o) => {
          const changed = { ...o, ...patch }
          if ((patch.w || patch.h) && o.props?.templateId)
            changed.props = { ...changed.props, templateOverride: 'true' }
          return changed
        })
      )
    )
  }
  return (
    <>
      <section>
        <div className="ed-flex">
          <h3>{single ? label(b, single.kind) : 'Выбрано: ' + ids.length}</h3>
          <button title="Дублировать (Ctrl+D)" onClick={() => duplicate()}>
            <Copy />
          </button>
          <button title="Повернуть на 90°" onClick={() => apply(transform(b.objects, ids, zero, 90))}>
            <RotateCw />
          </button>
          <button className="ed-warn" title="Удалить" onClick={remove}>
            <Trash2 />
          </button>
        </div>
        {!single && (
          <>
            <div className="ed-flex">
              {(['x', 'y'] as const).map((axis) => (
                <button key={axis} onClick={() => apply(align(b.objects, ids, axis, false))}>
                  {axis === 'x' ? <AlignHorizontalJustifyCenter /> : <AlignVerticalJustifyCenter />}По{' '}
                  {axis.toUpperCase()}
                </button>
              ))}
            </div>
            {items.length > 2 && (
              <div className="ed-flex">
                {(['x', 'y'] as const).map((axis) => (
                  <button key={axis} onClick={() => apply(align(b.objects, ids, axis, true))}>
                    Разнести {axis.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
            {items.every((o) => !o.polygon?.length) && (
              <div className="ed-pair">
                <NumberField
                  name="Ширина всем"
                  min={0.01}
                  value={items[0].w || 0.6}
                  onChange={(w) => edit({ w })}
                />
                <NumberField
                  name="Глубина всем"
                  min={0.01}
                  value={items[0].h || 0.6}
                  onChange={(h) => edit({ h })}
                />
              </div>
            )}
          </>
        )}
        {!items.some(structural) && (
          <details>
            <summary>Повторить или сохранить</summary>
            <div className="ed-pair">
              <NumberField name="Шаг X, м" value={offset.x} onChange={(x) => setOffset({ ...offset, x })} />
              <NumberField name="Шаг Y, м" value={offset.y} onChange={(y) => setOffset({ ...offset, y })} />
            </div>
            <NumberField
              name="Копий"
              value={count}
              min={1}
              max={64}
              onChange={(n) => setCount(Math.floor(n))}
            />
            <button onClick={() => duplicate(offset.x, offset.y, count)}>Повторить</button>
            <button onClick={template}>В шаблоны</button>
          </details>
        )}
      </section>
      {single && <Properties b={b} item={single} edit={edit} />}
    </>
  )
}
