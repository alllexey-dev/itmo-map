import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { ButtonGroup } from '@astryxdesign/core/ButtonGroup'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { IconButton } from '@astryxdesign/core/IconButton'
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { useToast } from '@astryxdesign/core/Toast'
import { Token } from '@astryxdesign/core/Token'
import {
  ArrowLeft,
  Check,
  Download,
  Ellipsis,
  Eye,
  GitCompare,
  Hand,
  History,
  Keyboard,
  Magnet,
  Maximize,
  Minus,
  MousePointer2,
  PanelLeft,
  PenLine,
  Plus,
  Redo2,
  RefreshCw,
  Save,
  Undo2,
} from 'lucide-react'
import type { Work } from '../api'
import { orient } from '../frame'
import type { Building, Edge, MapObject, RouteNode } from '../model'
import { floor, floorText, indexPlaces } from '../viewer/catalog'
import { corners } from '../viewer/layout'
import { routes } from '../viewer/routes'
import Viewer from '../viewer/Viewer'
import { Canvas, type Tool, type View } from './Canvas'
import { changesText, count, describe, type Target } from './changes'
import { Frame, Note } from './Fields'
import { align, bounds, copyGroup, nearestWall, transform, uid, zero } from './geometry'
import { Inspector, type Actions } from './Inspector'
import { exportJSON, makeTemplate } from './library'
import { Library, type Tab } from './Shelf'
import { NodePanel, Passage, RouteTest, type Trial } from './Paths'
import {
  applyEdits,
  deskOf,
  edgeKey,
  familyOf,
  inside,
  isItem,
  kidsOf,
  movers,
  overlap,
  removeAll,
  rename,
  sideOf,
  toLocal,
  toWorld,
  type Edit,
} from './plan'
import { Conflicts, Publish, Versions } from './Release'
import { Keys, NewTemplate, TemplateSize, Transfer, Types } from './Tools'
import type { Draft } from './useWork'
import './editor.css'

const HINTS: Partial<Record<Tool['id'], string>> = {
  pan: 'Перетаскивайте план. V вернёт выбор',
  place: 'Кликните, чтобы поставить. R поворачивает, с Shift можно поставить несколько',
  wall: 'Кликайте по углам. Enter закончит, Backspace уберёт точку',
  room: 'Обведите углы и замкните контур на первой точке',
  door: 'Кликните по стене',
}
const STEPS = 80
const nothing: string[] = []

type Open =
  | { id: 'publish' | 'versions' | 'conflicts' | 'types' | 'transfer' | 'template' | 'keys' }
  | { id: 'size'; template: string }

interface Props {
  draft: Draft
  work: Work
  building: Building
  isAdmin: boolean
  canPublish: boolean
  isDemo: boolean
  initialId?: string
  mapHref: string
  /** The name of the building, or the choice of one. */
  title: ReactNode
  account: ReactNode
}

export function Editor({
  draft,
  work,
  building,
  isAdmin,
  canPublish,
  isDemo,
  initialId,
  mapHref,
  title,
  account,
}: Props) {
  const toast = useToast()
  const byId = useMemo(() => new Map(building.objects.map((o) => [o.id, o])), [building.objects])
  const index = useMemo(() => indexPlaces(building), [building])
  const changes = useMemo(() => describe(work.current, building), [work, building])
  const levels = useMemo(
    () => [...new Set([...building.objects, ...building.nodes].map((o) => o.level))].sort((a, b) => b - a),
    [building.objects, building.nodes]
  )

  const [initial] = useState(() => {
    const asked = initialId ? byId.get(initialId) : undefined
    if (asked) return asked
    // The work usually starts where the seats are.
    const seat = building.objects.find((o) => o.kind === 'seat' && o.room)
    return seat && byId.get(seat.room!)
  })
  const [level, setLevel] = useState(initial?.level ?? levels.at(-1) ?? 0)
  const [tool, pickTool] = useState<Tool>({ id: 'select' })
  const [picked, setPicked] = useState<string[]>(() => (initialId && initial ? [initial.id] : []))
  const [roomId, setRoom] = useState(initial?.kind === 'room' ? initial.id : initial?.room)
  const [tab, setTab] = useState<Tab>('things')
  const [passageKey, setPassage] = useState<string>()
  const [points, setPoints] = useState<string[]>([])
  const [trial, setTrial] = useState<Trial>({ variant: 0 })
  const [focus, setFocus] = useState<{ at: MapObject | Target; key: number } | undefined>(
    initial && { at: initial, key: 0 }
  )
  const [isPreview, setPreview] = useState(false)
  const [isLibrary, setLibrary] = useState(true)
  const [isSnapping, setSnapping] = useState(true)
  const [compared, setCompared] = useState('')
  const [dialog, setDialog] = useState<Open>()
  const view = useRef<View>(null)

  const [past, setPast] = useState<Building[]>([])
  const [future, setFuture] = useState<Building[]>([])
  const [epoch, setEpoch] = useState(draft.epoch)
  if (epoch !== draft.epoch) {
    // The server gave another draft: the steps of the old one lead nowhere.
    setEpoch(draft.epoch)
    setPast([])
    setFuture([])
    setPicked([])
    setPoints([])
  }

  const chosen = picked.flatMap((id) => byId.get(id) ?? [])
  const selection = chosen.map((o) => o.id)
  const room = roomId ? byId.get(roomId) : undefined
  const passage = passageKey ? building.edges.find((e) => edgeKey(e) === passageKey) : undefined
  const nodes = points.flatMap((id) => building.nodes.find((n) => n.id === id) ?? [])
  const isPaths = tool.id === 'paths'
  const paths = useMemo(
    () => (isPaths && trial.from && trial.to ? routes(building, trial.from, trial.to) : []),
    [isPaths, building, trial.from, trial.to]
  )
  const route = useMemo(() => {
    const path = paths[trial.variant] ?? paths[0]
    return path && new Set(path.edges.map(edgeKey))
  }, [paths, trial.variant])

  function setTool(next: Tool) {
    pickTool(next)
    setPassage(undefined)
    if (next.id !== 'paths') setPoints([])
    if (next.id !== 'select') setPicked([])
  }
  function remember(o?: MapObject) {
    const own = o?.kind === 'room' ? o.id : o?.room
    if (own) setRoom(own)
  }
  function select(ids: string[]) {
    setPicked(ids)
    remember(byId.get(ids[0]))
  }
  function show(at: MapObject | Target) {
    if (at.level !== level) setLevel(at.level)
    setFocus((f) => ({ at, key: (f?.key ?? 0) + 1 }))
  }
  function open(o: MapObject) {
    setTool({ id: 'select' })
    show(o)
    select([o.id])
  }
  function save(next: Building, ids?: string[]) {
    if (next === building) return
    setPast([...past, building].slice(-STEPS))
    setFuture([])
    draft.setBuilding(next)
    if (ids) {
      setPicked(ids)
      if (ids[0]) remember(next.objects.find((o) => o.id === ids[0]))
    }
  }
  const commit = (edits: Edit[], ids?: string[]) => {
    if (edits.length) save(applyEdits(building, edits), ids)
  }
  function undo() {
    const value = past.at(-1)
    if (!value) return
    setPast(past.slice(0, -1))
    setFuture([...future, building])
    draft.setBuilding(value)
  }
  function redo() {
    const value = future.at(-1)
    if (!value) return
    setFuture(future.slice(0, -1))
    setPast([...past, building])
    draft.setBuilding(value)
  }

  function remove() {
    if (nodes.length) {
      const gone = new Set(points)
      save({
        ...building,
        nodes: building.nodes.filter((n) => !gone.has(n.id)),
        edges: building.edges.filter((e) => !gone.has(e.from) && !gone.has(e.to)),
      })
      setPoints([])
    } else if (chosen.length) save(removeAll(building, chosen), [])
  }
  function turn(angle: number) {
    const door = chosen.length === 1 && chosen[0].kind === 'door' ? chosen[0] : undefined
    if (door)
      return commit([
        { ...door, props: { ...door.props, swing: door.props?.swing === 'right' ? 'left' : 'right' } },
      ])
    const items = chosen.filter((o) => o.kind !== 'door')
    if (!items.length) return
    const ids = [...new Set(items.flatMap((o) => (deskOf(o) ? [o.id] : movers(building.objects, [o]))))]
    save({ ...building, objects: transform(building.objects, ids, zero, angle) })
  }
  /** Copies with everything that stands on the originals. A door needs a wall to stand in. */
  function copies(items: MapObject[], shift: { x: number; y: number }) {
    const family = familyOf(building.objects, movers(building.objects, items))
    const all = copyGroup(family, level, shift, building.objects)
    const ids = items.flatMap((o) => all[family.indexOf(o)]?.id ?? [])
    const own = new Set<string>(all.map((o) => o.id))
    const next = all.flatMap((o) =>
      o.kind === 'door' && !own.has(o.anchor?.id ?? '') ? (nearestWall(building.objects, o) ?? []) : o
    )
    return { next, ids: ids.filter((id) => next.some((o) => o.id === id)) }
  }
  /** The last copy: repeating it keeps the same step, which makes a row. */
  const row = useRef<{ ids: string; x: number; y: number }>(undefined)
  function duplicate() {
    const items = chosen.map((o) => byId.get(deskOf(o) ?? '') ?? o)
    if (!items.length) return
    const lead = items[0]
    const key = selection.join()
    let shift = row.current?.ids === key ? row.current : undefined
    if (!shift) {
      const box = bounds(corners(lead).map((p) => orient(p, -(lead.angle ?? 0))))
      const w = box.w + (lead.kind === 'desk' ? 1.3 : 0.2),
        h = box.h + 0.15
      const polygon = lead.room ? byId.get(lead.room)?.polygon : undefined
      const others = building.objects.filter((o) => o.kind === 'desk' && o.room === lead.room)
      const free = isItem(lead)
        ? [
            { x: 0, y: h },
            { x: 0, y: -h },
            { x: w, y: 0 },
            { x: -w, y: 0 },
          ].find((d) =>
            items.every((o) => {
              const at = { ...o, ...toWorld({ x: o.x, y: o.y, angle: lead.angle }, d) }
              return (!polygon || inside(polygon, at)) && !others.some((q) => overlap(at, q))
            })
          )
        : undefined
      const d = orient(free ?? { x: 0.4, y: 0.4 }, lead.angle ?? 0)
      shift = { ids: '', x: d.x, y: d.y }
    }
    const { next, ids } = copies([...new Set(items)], shift)
    row.current = { ids: ids.join(), x: shift.x, y: shift.y }
    if (next.length) save({ ...building, objects: building.objects.concat(next) }, ids)
  }
  function repeat(dx: number, dy: number, times: number) {
    const d = orient({ x: dx, y: dy }, building.bearing)
    const all = Array.from({ length: times }, (_, i) =>
      copies(chosen, { x: d.x * (i + 1), y: d.y * (i + 1) })
    )
    save(
      { ...building, objects: building.objects.concat(all.flatMap((v) => v.next)) },
      all.flatMap((v) => v.ids)
    )
  }
  function lineUp() {
    const [lead, ...rest] = chosen
    const far = (axis: 'x' | 'y') => Math.max(...rest.map((o) => Math.abs(toLocal(lead, o)[axis])))
    const axis = far('x') < far('y') ? 'x' : 'y'
    commit(
      rest.map((o) => ({
        ...o,
        ...toWorld(lead, { ...toLocal(lead, o), [axis]: 0 }),
        angle: lead.angle,
      }))
    )
  }
  function spread() {
    const [lead] = chosen
    const far = (axis: 'x' | 'y') => {
      const v = chosen.map((o) => toLocal(lead, o)[axis])
      return Math.max(...v) - Math.min(...v)
    }
    const axis = far('x') > far('y') ? 'x' : 'y'
    const line = chosen.map((o) => ({ o, p: toLocal(lead, o) })).sort((a, b) => a.p[axis] - b.p[axis])
    const from = line[0].p[axis],
      gap = (line.at(-1)!.p[axis] - from) / (line.length - 1)
    commit(
      line
        .slice(1, -1)
        .map(({ o, p }, i) => ({ ...o, ...toWorld(lead, { ...p, [axis]: from + gap * (i + 1) }) }))
    )
  }
  function numberFree() {
    const seats = chosen
      .flatMap((o) => (o.kind === 'seat' ? [o] : kidsOf(building.objects, o.id)))
      .filter((k) => k.kind === 'seat')
    const used = new Set(
      building.objects.filter((o) => o.kind === 'seat' && o.room === seats[0]?.room).map((o) => o.name)
    )
    let n = 1
    commit(
      seats
        .filter((k) => !k.name)
        .sort((a, b) => Number(sideOf(a) === 'right') - Number(sideOf(b) === 'right'))
        .map((k) => {
          while (used.has(String(n))) n++
          used.add(String(n))
          return rename(k, String(n))
        })
    )
  }
  function startNumbering() {
    if (room) show(room)
    const seats = building.objects.filter((o) => o.kind === 'seat' && o.room === room?.id)
    let next = 1
    // New seats continue the count; when all have numbers, this is a recount from one.
    if (seats.some((o) => !o.name)) while (seats.some((o) => o.name === String(next))) next++
    setTool({ id: 'number', next })
  }
  function numbered(seat: MapObject) {
    if (tool.id !== 'number') return
    const name = String(tool.next)
    // The number moves here from whoever had it, so the count never makes twins.
    const had = building.objects.find(
      (o) => o.kind === 'seat' && o.room === seat.room && o.name === name && o.id !== seat.id
    )
    commit([rename(seat, name), ...(had ? [rename(had, '')] : [])])
    pickTool({ id: 'number', next: tool.next + 1 })
  }
  function saveTemplate(name: string) {
    const group = familyOf(building.objects, movers(building.objects, chosen))
    const key = uid(),
      template = makeTemplate(name, group),
      instance = uid()
    const parts = new Map(group.map((o, i) => [o.id, template.objects[i].id]))
    save({
      ...building,
      templates: { ...building.templates, [key]: template },
      objects: building.objects.map((o) =>
        parts.has(o.id)
          ? {
              ...o,
              props: {
                ...o.props,
                templateId: key,
                templateKey: parts.get(o.id)!,
                templateGroup: instance,
                templateVersion: '1',
              },
            }
          : o
      ),
    })
    setDialog(undefined)
    setLibrary(true)
    setTab('things')
    toast({ body: `Шаблон «${name}» сохранён`, type: 'info' })
  }

  const actions: Actions = {
    close: () => setPicked([]),
    commit,
    apply: save,
    duplicate,
    turn,
    remove,
    align: lineUp,
    spread,
    line: (axis, isEven) => save({ ...building, objects: align(building.objects, selection, axis, isEven) }),
    repeat,
    saveTemplate: () => setDialog({ id: 'template' }),
    number: numberFree,
    select,
  }

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented) return
      const mod = e.metaKey || e.ctrlKey
      const run = (action: () => void) => {
        e.preventDefault()
        action()
      }
      if (mod && e.code === 'KeyS') return run(() => void draft.save())
      if (
        dialog ||
        (e.target as Element).closest?.(
          'input,textarea,select,[contenteditable],[role=dialog],[role=menu],[role=listbox]'
        )
      )
        return
      if (isPreview) {
        if (e.key === 'Escape') run(() => setPreview(false))
        return
      }
      if (mod && e.code === 'KeyZ') return run(e.shiftKey ? redo : undo)
      if (mod && e.code === 'KeyY') return run(redo)
      if (mod && e.code === 'KeyD') return run(duplicate)
      if (mod) return
      if (e.key === 'Escape')
        return run(() => {
          if (passageKey || points.length) {
            setPassage(undefined)
            setPoints([])
          } else if (tool.id !== 'select') setTool({ id: 'select' })
          else setPicked([])
        })
      if (e.key === 'Delete' || e.key === 'Backspace') return run(remove)
      if (e.code === 'KeyV') return run(() => setTool({ id: 'select' }))
      if (e.code === 'KeyH') return run(() => setTool({ id: 'pan' }))
      if (!chosen.length) return
      if (e.code === 'KeyR') return run(() => turn(90))
      if (e.key.startsWith('Arrow')) {
        const far = e.shiftKey ? 1 : 0.1
        const d = orient(
          {
            x: (Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')) * far,
            y: (Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')) * far,
          },
          building.bearing
        )
        // A seat moves by itself here: this is the way to put it exactly.
        const ids = [...new Set(chosen.flatMap((o) => (deskOf(o) ? [o.id] : movers(building.objects, [o]))))]
        run(() => save({ ...building, objects: transform(building.objects, ids, d) }))
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  function go(at: Target) {
    setDialog(undefined)
    setPreview(false)
    const o = byId.get(at.id)
    if (o) return open(o)
    const node = building.nodes.find((n) => n.id === at.id)
    if (node) {
      setTool({ id: 'paths' })
      setPoints([node.id])
    } else setTool({ id: 'select' })
    show(at)
  }
  function openNode(n: RouteNode) {
    setPassage(undefined)
    setPoints([n.id])
    show(n)
  }
  async function release(note: string) {
    if (!(await draft.act(canPublish ? 'publish' : 'submit', { note }))) return setDialog(undefined)
    setDialog(undefined)
    toast({
      body: canPublish ? 'Опубликовано. Студенты уже видят новый план' : 'Черновик отправлен на проверку',
      type: 'info',
    })
  }

  const isWaiting = draft.isDirty || draft.isSaving
  const hasDraft = work.draft.version > 0
  const canRelease = (hasDraft || draft.isDirty) && changes.length > 0 && !draft.isStale
  const state = draft.isSaving
    ? 'Сохраняем'
    : draft.isDirty
      ? 'Не сохранено'
      : hasDraft
        ? draft.isSubmitted
          ? 'На проверке'
          : changes.length
            ? `Черновик · ${changesText(changes.length)}`
            : 'Черновик без изменений'
        : `Версия ${work.revision}, изменений нет`

  const mark = (isOn: boolean) => (isOn ? <Check size={16} /> : undefined)
  const bar = (
    <header className="editor-bar">
      <HStack gap={2} vAlign="center">
        <IconButton
          label="К карте"
          tooltip="К карте"
          variant="ghost"
          icon={<ArrowLeft size={18} />}
          href={mapHref}
        />
        <VStack gap={0} className="editor-name">
          {title}
          <Text type="supporting" color="secondary" aria-live="polite" className="editor-state">
            {state}
          </Text>
        </VStack>
        {isDemo && <Token label="Демо" size="sm" />}
      </HStack>
      <StackItem size="fill" />
      {isPreview ? (
        <Button
          label="Вернуться к правкам"
          variant="primary"
          icon={<PenLine size={16} />}
          onClick={() => setPreview(false)}
        />
      ) : (
        <HStack gap={2} vAlign="center">
          <ButtonGroup label="История">
            <IconButton
              label="Отменить"
              tooltip="Отменить · ⌘Z"
              icon={<Undo2 size={16} />}
              isDisabled={!past.length}
              onClick={undo}
            />
            <IconButton
              label="Повторить"
              tooltip="Повторить · ⇧⌘Z"
              icon={<Redo2 size={16} />}
              isDisabled={!future.length}
              onClick={redo}
            />
          </ButtonGroup>
          {!!work.conflicts?.length && (
            <Button
              label={`Источник: ${work.conflicts.length}`}
              variant="ghost"
              icon={<RefreshCw size={16} />}
              tooltip="Источник плана обновился и спорит с вашими правками"
              onClick={() => setDialog({ id: 'conflicts' })}
            />
          )}
          <Button
            label="Глазами студента"
            variant="ghost"
            icon={<Eye size={16} />}
            onClick={() => {
              setTool({ id: 'select' })
              setPreview(true)
            }}
          />
          <Button
            label={canPublish ? 'Опубликовать' : draft.isSubmitted ? 'Отправлено' : 'На проверку'}
            variant="primary"
            isDisabled={!canRelease || (!canPublish && draft.isSubmitted)}
            onClick={() => setDialog({ id: 'publish' })}
          />
          <DropdownMenu
            alignment="end"
            hasChevron={false}
            button={{
              label: 'Ещё',
              variant: 'ghost',
              isIconOnly: true,
              icon: <Ellipsis size={16} />,
            }}
            items={[
              {
                label: 'Версии плана',
                icon: <History size={16} />,
                onClick: () => setDialog({ id: 'versions' }),
              },
              {
                label: 'Сохранить сейчас',
                icon: <Save size={16} />,
                isDisabled: !isWaiting || draft.isStale,
                onClick: () => void draft.save(),
              },
              {
                label: 'Скачать копию',
                icon: <Download size={16} />,
                onClick: () => exportJSON(building, 'draft'),
              },
              { type: 'divider' },
              {
                type: 'section',
                title: 'Контур поверх плана',
                items: [
                  {
                    label: 'Без контура',
                    icon: <GitCompare size={16} />,
                    endContent: mark(!compared),
                    onClick: () => setCompared(''),
                  },
                  {
                    label: 'Опубликованный план',
                    icon: <GitCompare size={16} />,
                    endContent: mark(compared === 'current'),
                    onClick: () => setCompared('current'),
                  },
                  ...(work.source
                    ? [
                        {
                          label: 'План источника',
                          icon: <GitCompare size={16} />,
                          endContent: mark(compared === 'source'),
                          onClick: () => setCompared('source'),
                        },
                      ]
                    : []),
                ],
              },
              { type: 'divider' },
              {
                label: 'Горячие клавиши',
                icon: <Keyboard size={16} />,
                onClick: () => setDialog({ id: 'keys' }),
              },
            ]}
          />
        </HStack>
      )}
      {account}
    </header>
  )

  const hint =
    tool.id === 'number'
      ? `Кликните по месту: оно станет номером ${tool.next}. Esc закончит`
      : tool.id === 'paths'
        ? tool.isAdding
          ? 'Кликните, где поставить точку. Esc закончит'
          : undefined
        : HINTS[tool.id]
  const other = compared === 'current' ? work.current : compared === 'source' ? work.source : undefined

  return (
    <div className="editor" data-library={isLibrary || undefined}>
      {bar}
      {isLibrary && (
        <Library
          building={building}
          index={index}
          level={level}
          room={room}
          isAdmin={isAdmin}
          tool={tool}
          tab={tab}
          setTab={setTab}
          setTool={setTool}
          setRoom={setRoom}
          selected={selection}
          numberAll={startNumbering}
          open={open}
          resizeTemplate={(template) => setDialog({ id: 'size', template })}
          editTypes={() => setDialog({ id: 'types' })}
          transfer={() => setDialog({ id: 'transfer' })}
          routes={<RouteTest b={building} trial={trial} setTrial={setTrial} paths={paths} />}
        />
      )}
      <main className="editor-stage" inert={isPreview}>
        <Canvas
          building={building}
          compare={other}
          level={level}
          tool={tool}
          selection={isPaths ? nothing : selection}
          isSnapping={isSnapping}
          focus={focus}
          passage={passageKey}
          points={points}
          route={route}
          select={select}
          apply={save}
          pickPassage={(e: Edge) => {
            setPoints([])
            setPassage(edgeKey(e))
          }}
          pickPoints={(ids) => {
            setPassage(undefined)
            setPoints(ids)
          }}
          addNode={(at) => {
            const node: RouteNode = { id: uid(), x: at.x, y: at.y, level }
            save({ ...building, nodes: [...building.nodes, node] })
            pickTool({ id: 'paths' })
            setPassage(undefined)
            setPoints([node.id])
          }}
          numbered={numbered}
          done={(isKept) => {
            if (!isKept) pickTool({ id: 'select' })
          }}
          view={view}
        />
        <nav className="editor-floors" aria-label="Этажи">
          <ButtonGroup label="Этаж" orientation="vertical" elevation="low">
            {levels.map((l) => (
              <Button
                key={l}
                label={floorText(l)}
                width={36}
                aria-pressed={l === level}
                variant={l === level ? 'primary' : 'secondary'}
                onClick={() => {
                  setLevel(l)
                  setPicked([])
                  setPoints([])
                }}
              >
                {floor(l)}
              </Button>
            ))}
          </ButtonGroup>
        </nav>
        <nav className="editor-zoom" aria-label="Вид">
          <ButtonGroup label="Инструмент" elevation="low">
            <IconButton
              label="Библиотека"
              tooltip={isLibrary ? 'Скрыть библиотеку' : 'Показать библиотеку'}
              icon={<PanelLeft size={16} />}
              aria-pressed={isLibrary}
              onClick={() => setLibrary(!isLibrary)}
            />
            <IconButton
              label="Выбор"
              tooltip="Выбор · V"
              icon={<MousePointer2 size={16} />}
              aria-pressed={tool.id === 'select'}
              variant={tool.id === 'select' ? 'primary' : 'secondary'}
              onClick={() => setTool({ id: 'select' })}
            />
            <IconButton
              label="Двигать план"
              tooltip="Двигать план · H"
              icon={<Hand size={16} />}
              aria-pressed={tool.id === 'pan'}
              variant={tool.id === 'pan' ? 'primary' : 'secondary'}
              onClick={() => setTool({ id: 'pan' })}
            />
            <IconButton
              label="Прилипание"
              tooltip={isSnapping ? 'Прилипание к стенам и рядам включено' : 'Прилипание выключено'}
              icon={<Magnet size={16} />}
              aria-pressed={isSnapping}
              variant={isSnapping ? 'primary' : 'secondary'}
              onClick={() => setSnapping(!isSnapping)}
            />
          </ButtonGroup>
          <ButtonGroup label="Масштаб" elevation="low">
            <IconButton
              label="Отдалить"
              icon={<Minus size={16} />}
              onClick={() => view.current?.zoom(1 / 1.35)}
            />
            <IconButton
              label="Приблизить"
              icon={<Plus size={16} />}
              onClick={() => view.current?.zoom(1.35)}
            />
            <IconButton
              label={chosen.length ? 'Показать выбранное' : 'Весь этаж'}
              tooltip={chosen.length ? 'Показать выбранное' : 'Весь этаж'}
              icon={<Maximize size={16} />}
              onClick={() => view.current?.fit(chosen)}
            />
          </ButtonGroup>
        </nav>
        {hint && (
          <div className="editor-hint" role="status">
            <Text type="supporting">{hint}</Text>
            <Button label="Готово" size="sm" variant="ghost" onClick={() => setTool({ id: 'select' })} />
          </div>
        )}
        {isPaths ? (
          passage ? (
            <Passage
              key={passageKey}
              b={building}
              apply={save}
              edge={passage}
              close={() => setPassage(undefined)}
              openNode={openNode}
            />
          ) : nodes.length === 1 ? (
            <NodePanel
              key={nodes[0].id}
              b={building}
              apply={save}
              node={nodes[0]}
              close={() => setPoints([])}
              remove={remove}
            />
          ) : nodes.length ? (
            <Frame title={count(nodes.length, ['точка', 'точки', 'точек'])} close={() => setPoints([])}>
              <Button label="Удалить точки и связи" width="100%" onClick={remove} />
            </Frame>
          ) : (
            <Frame title="Проходы" close={() => setTool({ id: 'select' })}>
              <Note>
                Нажмите на линию, чтобы закрыть проход, или на точку, чтобы изменить её связи. Рамкой с Shift
                можно выбрать несколько точек
              </Note>
            </Frame>
          )
        ) : (
          <Inspector b={building} chosen={chosen} a={actions} />
        )}
      </main>
      {isPreview && (
        <div className="editor-preview">
          <Viewer
            building={building}
            initialId={room?.level === level ? room.id : undefined}
            preview
            demo={isDemo}
          />
        </div>
      )}
      {(draft.error || draft.isStale) && (
        <div className="editor-problem">
          {draft.error ? (
            <Banner
              status="error"
              title={draft.isDirty ? 'Черновик не сохранён' : 'Не получилось'}
              description={draft.error}
              isDismissable={!draft.isDirty}
              onDismiss={draft.dismiss}
              endContent={
                draft.isDirty && (
                  <HStack gap={2}>
                    <Button label="Скачать копию" size="sm" onClick={() => exportJSON(building, 'draft')} />
                    <Button label="Повторить" size="sm" variant="primary" onClick={() => void draft.save()} />
                  </HStack>
                )
              }
            />
          ) : (
            <Banner
              status="warning"
              title="Опубликованный план изменился"
              description="Черновик сделан от старой версии. Скачайте копию, удалите его и повторите правки на новом плане"
              endContent={
                <HStack gap={2}>
                  <Button label="Скачать копию" size="sm" onClick={() => exportJSON(building, 'draft')} />
                  <Button label="К версиям" size="sm" onClick={() => setDialog({ id: 'versions' })} />
                </HStack>
              }
            />
          )}
        </div>
      )}

      {dialog?.id === 'publish' && (
        <Publish
          work={work}
          building={building}
          changes={changes}
          canPublish={canPublish}
          isWaiting={isWaiting}
          close={() => setDialog(undefined)}
          go={go}
          revert={(c) => save(c.revert(building), [])}
          release={(note) => void release(note)}
        />
      )}
      {dialog?.id === 'versions' && (
        <Versions
          work={work}
          canPublish={canPublish}
          isBusy={isWaiting && !draft.isStale}
          close={() => setDialog(undefined)}
          act={(action, to, request) => {
            void draft.act(action, { to, request }).then((ok) => {
              setDialog(undefined)
              if (ok)
                toast({
                  body: {
                    take: 'Черновик открыт. Проверьте его и опубликуйте',
                    discard: 'Черновик удалён',
                    rollback: 'Версия возвращена, студенты уже видят её',
                    revert: 'Правки отменены, студенты уже видят новый план',
                  }[action],
                  type: 'info',
                })
            })
          }}
        />
      )}
      {dialog?.id === 'conflicts' && (
        <Conflicts work={work} building={building} close={() => setDialog(undefined)} go={go} />
      )}
      {dialog?.id === 'types' && <Types b={building} apply={save} close={() => setDialog(undefined)} />}
      {dialog?.id === 'size' && building.templates?.[dialog.template] && (
        <TemplateSize b={building} id={dialog.template} apply={save} close={() => setDialog(undefined)} />
      )}
      {dialog?.id === 'transfer' && (
        <Transfer
          b={building}
          items={familyOf(building.objects, movers(building.objects, chosen))}
          level={level}
          centre={() => view.current!.centre()}
          apply={save}
          close={() => setDialog(undefined)}
        />
      )}
      {dialog?.id === 'template' && <NewTemplate save={saveTemplate} close={() => setDialog(undefined)} />}
      {dialog?.id === 'keys' && <Keys close={() => setDialog(undefined)} />}
    </div>
  )
}
