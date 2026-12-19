import { useState, useMemo } from 'react'
import type { Building, Edge, RouteNode } from '../model'
import type { Path } from '../viewer/routes'
import { closed } from '../viewer/routes'
import { distance } from './geometry'
import { label } from './library'
import { NumberField, When, Pick } from './Fields'

const kinds: Record<string, string> = {
  walk: 'Проход',
  stairs: 'Лестница',
  lift: 'Лифт',
  ramp: 'Пандус',
  yard: 'Двор',
}
const modes = { recommended: 'Основной', indoor: 'Без двора', stepFree: 'Без ступеней' }

function NodeMenu({
  b,
  name,
  value,
  choose,
  exclude,
}: {
  b: Building
  name: string
  value: string
  choose: (id: string) => void
  exclude?: string
}) {
  const names = useMemo(() => new Map(b.objects.map((o) => [o.id, o.name])), [b.objects])
  const indices = useMemo(() => new Map(b.nodes.map((n, i) => [n.id, i + 1])), [b.nodes])
  return (
    <div className="ed-pick">
      {name}
      <Pick
        items={b.nodes.filter((n) => n.id !== exclude)}
        current={value}
        name={name}
        empty="Выберите узел"
        choose={choose}
        describe={(n) =>
          '№' + indices.get(n.id) + ' · ' + (n.level + 1) + ' эт. ' + (names.get(n.object || '') || '')
        }
      />
    </div>
  )
}

export function RouteTest({
  b,
  test,
  setTest,
  paths,
  show,
  setShow,
}: {
  b: Building
  test: string[]
  setTest: (s: string[]) => void
  paths: Path[]
  show: number
  setShow: (n: number) => void
}) {
  return (
    <section>
      <h4>Проверка маршрута</h4>
      <NodeMenu b={b} value={test[0]} name="Откуда" choose={(v) => setTest([v, test[1]])} />
      <NodeMenu b={b} value={test[1]} name="Куда" choose={(v) => setTest([test[0], v])} />
      {test.every(Boolean) && !paths.length && <p className="ed-warn">Нет доступного пути</p>}
      {paths.map((path, i) => (
        <button key={i} className="ed-wide" aria-pressed={i === show} onClick={() => setShow(i)}>
          {path.modes.map((m) => modes[m]).join(', ')} · {+path.distance.toFixed(1)} м
        </button>
      ))}
      <p>
        Проверка учитывает направления, ограничения и действующие перекрытия. Узлы с серой заливкой
        недоступны.
      </p>
    </section>
  )
}

export function NodeInspector({
  b,
  node,
  save,
  remove,
}: {
  b: Building
  node: RouteNode
  save: (b: Building) => void
  remove: () => void
}) {
  const [target, setTarget] = useState('')
  const [both, setBoth] = useState(true)
  const end = b.nodes.find((n) => n.id === target)
  function edit(changes: Partial<RouteNode>) {
    save({ ...b, nodes: b.nodes.map((n) => (n === node ? { ...node, ...changes } : n)) })
  }
  function change(edge: Edge, patch: Partial<Edge>) {
    save({ ...b, edges: b.edges.map((e) => (e === edge ? { ...e, ...patch } : e)) })
  }
  function add(end: RouteNode) {
    const edge = {
      from: node.id,
      to: end.id,
      kind: node.level === end.level ? 'walk' : 'stairs',
      distance: Math.max(0.1, +Math.hypot(distance(node, end), 3 * (node.level - end.level)).toFixed(2)),
    }
    const edges = both ? [edge, { ...edge, from: end.id, to: node.id }] : [edge]
    save({
      ...b,
      edges: b.edges.concat(edges.filter((x) => !b.edges.some((e) => x.from === e.from && x.to === e.to))),
    })
    setTarget('')
  }
  return (
    <>
      <section>
        <h3>Узел №{b.nodes.indexOf(node) + 1}</h3>
        <div className="ed-pair">
          {(['x', 'y'] as const).map((axis) => (
            <NumberField
              key={axis}
              name={axis.toUpperCase() + ', м'}
              value={node[axis]}
              onChange={(n) => edit({ [axis]: n })}
            />
          ))}
        </div>
        <div className="ed-pick">
          Объект
          <Pick
            items={b.objects.filter((o) => o.level === node.level)}
            current={node.object}
            name="Объект"
            empty="Без привязки"
            describe={(o) => label(b, o.kind) + ' ' + (o.name || o.id.slice(0, 6))}
            choose={(object) => edit({ object: object || undefined })}
          />
        </div>
        <label>
          <input
            type="checkbox"
            checked={!!node.private}
            onChange={(e) => edit({ private: e.target.checked })}
          />{' '}
          Закрытая зона
        </label>
        <button className="ed-warn" onClick={remove}>
          Удалить узел и связи
        </button>
      </section>
      <section>
        <h4>Новая связь</h4>
        <NodeMenu b={b} name="К узлу" value={target} choose={setTarget} exclude={node.id} />
        <label>
          <input type="checkbox" checked={both} onChange={(e) => setBoth(e.target.checked)} /> В обе стороны
        </label>
        <button disabled={!end} onClick={() => end && add(end)}>
          Соединить
        </button>
      </section>
      <section>
        <h4>Исходящие связи</h4>
        <p>Обратное направление редактируется отдельно. Расстояния задаются вручную.</p>
        {b.edges
          .filter((e) => e.from === node.id)
          .map((edge, i) => (
            <details key={edge.to + i}>
              <summary>
                → №{b.nodes.findIndex((n) => n.id === edge.to) + 1} · {kinds[edge.kind]}{' '}
                {closed(edge, Date.now()) ? '· закрыто' : ''}
              </summary>
              <label>
                Тип
                <select
                  value={edge.kind}
                  onChange={(e) => change(edge, { kind: e.target.value, stepFree: false })}
                >
                  {Object.entries(kinds).map(([v, n]) => (
                    <option key={v} value={v}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <div className="ed-pair">
                <NumberField
                  name="Длина, м"
                  min={0.01}
                  value={edge.distance}
                  onChange={(distance) => change(edge, { distance })}
                />
                <NumberField
                  name="Вес"
                  min={0.01}
                  value={edge.weight ?? 1}
                  onChange={(weight) => change(edge, { weight })}
                />
              </div>
              {edge.kind !== 'stairs' && (
                <label>
                  <input
                    type="checkbox"
                    checked={!!edge.stepFree}
                    onChange={(e) => change(edge, { stepFree: e.target.checked })}
                  />{' '}
                  Проверено: без ступеней
                </label>
              )}
              <When name="Перекрыто до" value={edge.until} onChange={(until) => change(edge, { until })} />
              <label>
                Причина
                <input value={edge.reason || ''} onChange={(e) => change(edge, { reason: e.target.value })} />
              </label>
              <button
                className="ed-warn"
                onClick={() => save({ ...b, edges: b.edges.filter((e) => e !== edge) })}
              >
                Удалить связь
              </button>
            </details>
          ))}
      </section>
    </>
  )
}
