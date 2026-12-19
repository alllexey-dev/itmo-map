import { orient } from '../frame'
import { useEffect, useRef, useState } from 'react'
import {
  Eye,
  Hand,
  ListChecks,
  Magnet,
  MousePointer2,
  PanelLeft,
  PanelRight,
  Plus,
  Redo2,
  Route,
  Undo2,
  X,
} from 'lucide-react'
import type { Building, MapObject as Item, Point } from '../model'
import { routes } from '../viewer/routes'
import { copyGroup, descendants, removeObjects, transform, uid, zero } from './geometry'
import { label, makeTemplate, place } from './library'
import Canvas from './Canvas'
import { Palette, Transfer } from './Palette'
import { NodeInspector, RouteTest } from './Graph'
import { Inspector } from './Inspector'
import { Roster } from './Roster'
import './editor.css'

type Props = {
  building: Building
  admin?: boolean
  initialId?: string
  onChange: (b: Building) => void
  preview: () => void
  base?: Building
  source?: Building
}
const modes = ['Студия', 'Места', 'Маршруты']
const icons = [MousePointer2, ListChecks, Route]

export default function Editor(props: Props) {
  return <Studio key={props.building.id} {...props} />
}

function Studio({ building, initialId, admin, onChange, preview, base, source }: Props) {
  const b = {
    ...building,
    nodes: building.nodes || [],
    edges: building.edges || [],
    objects: building.objects || [],
    types: building.types || {},
  }
  const levels = Array.from(new Set([...b.objects, ...b.nodes].map((o) => o.level))).sort((a, b) => a - b)
  const initial = initialId ? b.objects.find((o) => o.id === initialId) : undefined
  const [level, setLevel] = useState(
    initial?.level ?? b.objects.find((o) => o.kind === 'seat')?.level ?? levels[0] ?? 0
  )
  const [mode, setMode] = useState(0)
  const [tool, setTool] = useState('')
  const [ids, select] = useState<string[]>([])
  const [nodeIds, selectNode] = useState<string[]>([])
  const [focus, show] = useState<Point | undefined>(initial)
  const [left, toggleLeft] = useState(true)
  const [right, toggleRight] = useState(() => window.innerWidth > 990)
  const [snap, setSnap] = useState(true)
  const [compare, overlay] = useState('')
  const [test, setTest] = useState(['', ''])
  const [index, setIndex] = useState(0)
  const history = useRef<{ past: Building[]; future: Building[]; last?: Building }>({ past: [], future: [] })
  const center = useRef<Point>(zero)
  const graph = mode === 2
  const picked = graph ? nodeIds : ids
  const choose = graph ? selectNode : select
  const node = b.nodes.find((n) => nodeIds.includes(n.id))
  const selectedIds = new Set(ids)
  const items = b.objects.filter((o) => selectedIds.has(o.id))
  const expanded = descendants(b.objects, ids)
  const group = b.objects.filter((o) => expanded.has(o.id))
  const paths = graph && test.every(Boolean) ? routes(b, test[0], test[1]) : []
  const pathIndex = paths[index] ? index : 0
  const { past, future } = history.current
  // A server-side replacement (e.g. revert) starts a separate undo chain.
  useEffect(() => {
    if (history.current.last && history.current.last !== building) {
      past.length = future.length = 0
      history.current.last = undefined
      select([])
      selectNode([])
    }
  }, [building])
  function apply(next: Building) {
    history.current.last = next
    onChange(next)
  }
  function save(next: Building) {
    if (past.length === 80) past.shift()
    past.push(b)
    future.length = 0
    apply(next)
  }
  function undo(redo = false) {
    const value = (redo ? future : past).pop()
    if (!value) return
    ;(redo ? past : future).push(b)
    apply(value)
    select(ids.filter((id) => value.objects.some((o) => o.id === id)))
    selectNode(nodeIds.filter((id) => value.nodes.some((n) => n.id === id)))
    setTool('')
  }
  function remove() {
    if (!picked.length) return
    if (graph)
      save({
        ...b,
        nodes: b.nodes.filter((n) => !nodeIds.includes(n.id)),
        edges: b.edges.filter((e) => !nodeIds.includes(e.from) && !nodeIds.includes(e.to)),
      })
    else save(removeObjects(b, ids))
    choose([])
  }
  function duplicate(dx = 0.4, dy = 0.4, count = 1) {
    if (!items.length || graph) return
    const copies = Array.from({ length: count }, (_, i) =>
      copyGroup(group, level, { x: dx * (i + 1), y: dy * (i + 1) }, b.objects)
    ).flat()
    save({ ...b, objects: b.objects.concat(copies) })
    select(copies.map((o) => o.id))
  }
  function template() {
    const name = prompt('Название шаблона')?.trim()
    if (!name) return
    const key = uid(),
      t = makeTemplate(name, group),
      instance = uid()
    const keys = new Map(group.map((o, i) => [o.id, t.objects[i].id]))
    save({
      ...b,
      templates: { ...b.templates, [key]: t },
      objects: b.objects.map((o) =>
        keys.has(o.id)
          ? {
              ...o,
              props: {
                ...o.props,
                templateId: key,
                templateKey: keys.get(o.id)!,
                templateGroup: instance,
                templateVersion: '1',
              },
            }
          : o
      ),
    })
    setMode(0)
    toggleLeft(true)
  }
  function put(p: Point) {
    if (graph) {
      const n = { ...p, id: uid(), level }
      save({ ...b, nodes: [...b.nodes, n] })
      selectNode([n.id])
    } else {
      const added = place(b, tool, level, p)
      save({ ...b, objects: b.objects.concat(added) })
      select(added.map((o) => o.id))
    }
    setTool('')
  }
  function locate(o: Item) {
    select([o.id])
    show({ x: o.x, y: o.y })
    setTool('')
  }
  function pickTool(k: string) {
    setTool(tool === k ? '' : k)
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        (e.target as Element)?.closest('input,textarea,select,[contenteditable]') ||
        !stage.current?.offsetWidth ||
        stage.current.closest('[inert]') ||
        getComputedStyle(stage.current).visibility === 'hidden' ||
        document.querySelector('dialog[open]')
      )
        return
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      if (mod && key === 'z') undo(e.shiftKey)
      else if (mod && key === 'y') undo(true)
      else if (mod && key === 'd') duplicate()
      else if (e.key === 'Escape') {
        setTool('')
        choose([])
      } else if (e.key === 'Delete' || e.key === 'Backspace') remove()
      else if (!mod && key === 'r' && items.length && !graph)
        save({ ...b, objects: transform(b.objects, ids, zero, 90) })
      else if (!mod && key === 'v') setTool('')
      else if (!mod && key === 'h') setTool('pan')
      else if (e.key.startsWith('Arrow') && items.length && !graph) {
        const d = e.shiftKey ? 1 : 0.1
        save({
          ...b,
          objects: transform(
            b.objects,
            ids,
            orient(
              {
                x: e.key === 'ArrowRight' ? d : e.key === 'ArrowLeft' ? -d : 0,
                y: e.key === 'ArrowDown' ? d : e.key === 'ArrowUp' ? -d : 0,
              },
              b.bearing
            )
          ),
        })
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const stage = useRef<HTMLDivElement>(null)
  const floor = b.objects.filter((o) => o.level === level)
  return (
    <div ref={stage} className="ed">
      <div className="ed-bar">
        <button title="Левая панель" aria-pressed={left} onClick={() => toggleLeft(!left)}>
          <PanelLeft />
        </button>
        <select
          aria-label="Этаж"
          value={level}
          onChange={(e) => {
            setLevel(+e.target.value)
            select([])
            selectNode([])
            show(undefined)
          }}
        >
          {levels.map((v) => (
            <option key={v} value={v}>
              {v >= 0 ? v + 1 : v} этаж
            </option>
          ))}
        </select>
        <div className="ed-tabs">
          {modes.map((name, i) => {
            const Icon = icons[i]
            return (
              <button
                key={i}
                title={name}
                aria-pressed={mode === i}
                onClick={() => {
                  setMode(i)
                  setTool('')
                  toggleLeft(true)
                }}
              >
                <Icon />
                <span>{name}</span>
              </button>
            )
          })}
        </div>
        <div className="ed-spacer" />
        <button title="Отменить (Ctrl+Z)" disabled={!past.length} onClick={() => undo()}>
          <Undo2 />
        </button>
        <button title="Повторить (Ctrl+Shift+Z)" disabled={!future.length} onClick={() => undo(true)}>
          <Redo2 />
        </button>
        {(base || source) && (
          <select aria-label="Сравнить контуры" value={compare} onChange={(e) => overlay(e.target.value)}>
            <option value="">Черновик</option>
            {base && <option value="base">+ Публикация</option>}
            {source && <option value="source">+ Источник</option>}
          </select>
        )}
        <button title="Правая панель" aria-pressed={right} onClick={() => toggleRight(!right)}>
          <PanelRight />
        </button>
      </div>
      <div className="ed-body">
        {left && (
          <aside className="ed-left">
            {mode === 0 ? (
              <>
                <Palette
                  b={b}
                  level={level}
                  ids={ids}
                  tool={tool}
                  choose={pickTool}
                  select={locate}
                  admin={admin}
                  save={save}
                />
                <Transfer b={b} items={group} level={level} center={() => center.current} save={save} />
              </>
            ) : graph ? (
              <>
                <section>
                  <button
                    className="ed-primary"
                    aria-pressed={tool === 'node'}
                    onClick={() => pickTool('node')}
                  >
                    <Plus />
                    Добавить узел
                  </button>
                  <p>Выберите узел на плане, чтобы настроить связи и перекрытия.</p>
                </section>
                <RouteTest
                  b={b}
                  test={test}
                  setTest={(s) => {
                    setTest(s)
                    setIndex(0)
                  }}
                  paths={paths}
                  show={pathIndex}
                  setShow={setIndex}
                />
              </>
            ) : (
              <Roster b={b} level={level} ids={ids} select={locate} />
            )}
          </aside>
        )}
        <div className="ed-work">
          <Canvas
            b={b}
            overlay={compare === 'base' ? base : compare === 'source' ? source : undefined}
            level={level}
            ids={picked}
            select={choose}
            tool={tool}
            graph={graph}
            path={paths[pathIndex]?.edges}
            snap={snap}
            save={save}
            place={put}
            focus={focus}
            center={center}
          />
          <div className="ed-tools">
            <button title="Выбор (V)" aria-pressed={!tool} onClick={() => setTool('')}>
              <MousePointer2 />
            </button>
            <button title="Панорама (H)" aria-pressed={tool === 'pan'} onClick={() => pickTool('pan')}>
              <Hand />
            </button>
            <button
              title="Привязка: 10 см и оси (Alt — временно отключить)"
              aria-pressed={snap}
              onClick={() => setSnap(!snap)}
            >
              <Magnet />
            </button>
          </div>
          {tool && tool !== 'pan' && (
            <button className="ed-hint" onClick={() => setTool('')}>
              {graph ? 'Узел' : b.templates?.[tool]?.name || label(b, tool)} · укажите точку <X />
            </button>
          )}
        </div>
        {right && (
          <aside className="ed-right">
            {graph && node ? (
              <NodeInspector key={node.id} b={b} node={node} save={save} remove={remove} />
            ) : !graph && items.length ? (
              <Inspector
                key={ids.join('|')}
                b={b}
                items={items}
                save={save}
                remove={remove}
                duplicate={duplicate}
                template={template}
              />
            ) : (
              <section>
                <h3>{graph ? 'Маршруты' : 'План этажа'}</h3>
                <div className="ed-stats">
                  {(graph
                    ? [
                        [b.nodes.filter((n) => n.level === level).length, 'Узлы'],
                        [b.edges.length, 'Связи в здании'],
                      ]
                    : [
                        [floor.filter((o) => o.kind === 'room').length, 'Помещения'],
                        [floor.filter((o) => o.kind === 'seat').length, 'Места'],
                      ]
                  ).map(([v, k]) => (
                    <div key={k}>
                      <strong>{v}</strong>
                      {k}
                    </div>
                  ))}
                </div>
                <h4>Управление</h4>
                <p>Выберите {graph ? 'узел' : 'объект'} на плане для настройки. Перетаскивайте мышью.</p>
                <p>
                  <kbd>Shift</kbd> + клик или рамка — группа
                </p>
                <p>
                  <kbd>H</kbd> двигать план · <kbd>V</kbd> выбор
                </p>
                {!graph && (
                  <>
                    <p>
                      <kbd>R</kbd> поворот · <kbd>Ctrl D</kbd> копия
                    </p>
                    <p>
                      <kbd>Alt</kbd> отключить привязку
                    </p>
                    <h4>Помещения</h4>
                    {floor
                      .filter((o) => o.kind === 'room')
                      .map((o) => (
                        <button key={o.id} className="ed-row" onClick={() => locate(o)}>
                          <b>{o.name || '—'}</b>
                          <span>{o.props?.title}</span>
                        </button>
                      ))}
                  </>
                )}
                <button className="ed-wide" onClick={preview}>
                  <Eye />
                  Студенческий вид
                </button>
              </section>
            )}
          </aside>
        )}
      </div>
    </div>
  )
}
