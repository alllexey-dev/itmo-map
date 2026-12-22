import { useMemo, useState } from 'react'
import { Button } from '@astryxdesign/core/Button'
import type { ISODateString } from '@astryxdesign/core/Calendar'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { DateInput } from '@astryxdesign/core/DateInput'
import { List, ListItem } from '@astryxdesign/core/List'
import { Selector } from '@astryxdesign/core/Selector'
import { VStack } from '@astryxdesign/core/Stack'
import { Switch } from '@astryxdesign/core/Switch'
import { Text } from '@astryxdesign/core/Text'
import { Plus, Trash2 } from 'lucide-react'
import type { Building, Edge, RouteNode } from '../model'
import { floorText } from '../viewer/catalog'
import type { Path } from '../viewer/routes'
import { variantName } from '../viewer/trip'
import { metres, nameOf } from './changes'
import { describeObject } from './Exact'
import { Field, Frame, More, Note, Num, Pair, Pick, When } from './Fields'
import { edgeKey, isClosed } from './plan'

const KINDS: Record<string, string> = {
  walk: 'Проход',
  stairs: 'Лестница',
  lift: 'Лифт',
  ramp: 'Пандус',
  yard: 'Двор',
}
const options = Object.entries(KINDS).map(([value, label]) => ({ value, label }))

/** Points are told by their number, floor and the object they lead to. */
export function useNodeNames(b: Building) {
  return useMemo(() => {
    const objects = new Map(b.objects.map((o) => [o.id, o]))
    const names = new Map(
      b.nodes.map((n, i) => {
        const object = n.object ? objects.get(n.object) : undefined
        return [
          n.id,
          [`№${i + 1}`, floorText(n.level), object && nameOf(b, object)].filter(Boolean).join(' · '),
        ]
      })
    )
    return (id: string) => names.get(id) ?? 'Точка удалена'
  }, [b])
}
const length = (a: RouteNode, b: RouteNode) =>
  Math.max(0.1, +Math.hypot(a.x - b.x, a.y - b.y, 3 * (a.level - b.level)).toFixed(2))

interface EditProps {
  b: Building
  apply: (next: Building) => void
}
const patch = (b: Building, edge: Edge, next: Partial<Edge>): Building => ({
  ...b,
  edges: b.edges.map((e) => (e === edge ? { ...e, ...next } : e)),
})

/** One direction of a passage in full. */
function Direction({ b, apply, edge }: EditProps & { edge: Edge }) {
  const set = (next: Partial<Edge>) => apply(patch(b, edge, next))
  return (
    <>
      <Selector
        label="Тип"
        width="100%"
        value={edge.kind}
        options={options}
        // Steps on the new kind of a passage have to be checked again.
        onChange={(kind) => set({ kind, stepFree: false })}
      />
      <Pair>
        <Num label="Длина, м" value={edge.distance} min={0.01} save={(distance) => set({ distance })} />
        <Num label="Вес" value={edge.weight ?? 1} min={0.01} save={(weight) => set({ weight })} />
      </Pair>
      {edge.kind !== 'stairs' && (
        <CheckboxInput
          label="Проверено: без ступеней"
          value={!!edge.stepFree}
          onChange={(stepFree) => set({ stepFree })}
        />
      )}
      <When label="Закрыто до" value={edge.until} save={(until) => set({ until: until || undefined })} />
      <Field
        label="Причина"
        value={edge.reason ?? ''}
        save={(reason) => set({ reason: reason || undefined })}
      />
      <Button
        label="Удалить это направление"
        icon={<Trash2 size={16} />}
        width="100%"
        onClick={() => apply({ ...b, edges: b.edges.filter((e) => e !== edge) })}
      />
    </>
  )
}

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('sv')

/** A passage between two points, both ways together. */
export function Passage({
  b,
  apply,
  edge,
  close,
  openNode,
}: EditProps & { edge: Edge; close: () => void; openNode: (node: RouteNode) => void }) {
  const nameOfNode = useNodeNames(b)
  const both = b.edges.filter((e) => edgeKey(e) === edgeKey(edge))
  const shut = both.find((e) => isClosed(e))
  const until = shut?.until ? new Date(shut.until) : undefined
  const set = (next: Partial<Edge>) =>
    apply({ ...b, edges: b.edges.map((e) => (both.includes(e) ? { ...e, ...next } : e)) })
  // It opens in the morning after the last closed day.
  const till = (date: string) => {
    const end = new Date(date + 'T00:00:00')
    end.setDate(end.getDate() + 1)
    return end.toISOString()
  }
  const last = until && Number.isFinite(until.getTime()) ? new Date(until.getTime() - 1) : undefined
  return (
    <Frame title={KINDS[edge.kind] ?? 'Проход'} hint={metres(edge.distance)} close={close}>
      <Switch
        label="Закрыт"
        description="Маршруты пойдут в обход"
        labelPosition="start"
        labelSpacing="spread"
        value={!!shut}
        onChange={(on) => set(on ? { until: till(day(14)) } : { until: undefined, reason: undefined })}
      />
      {shut && (
        <>
          <DateInput
            label="До какого числа"
            description="Потом проход откроется сам"
            width="100%"
            value={last?.toLocaleDateString('sv') as ISODateString | undefined}
            min={day(0) as ISODateString}
            onChange={(v) => v && set({ until: till(v) })}
          />
          <Field
            label="Почему закрыт"
            placeholder="Например, ремонт"
            value={shut.reason ?? ''}
            save={(reason) => set({ reason: reason || undefined })}
          />
        </>
      )}
      <VStack gap={2}>
        {both.map((e, i) => (
          <More key={e.from + i} title={`К точке ${nameOfNode(e.to)}`}>
            {() => (
              <>
                <Direction b={b} apply={apply} edge={e} />
                <Button
                  label="Открыть точку"
                  width="100%"
                  onClick={() => openNode(b.nodes.find((n) => n.id === e.to)!)}
                />
              </>
            )}
          </More>
        ))}
      </VStack>
      {both.length === 1 && (
        <Button
          label="Открыть в обратную сторону"
          width="100%"
          onClick={() => apply({ ...b, edges: [...b.edges, { ...edge, from: edge.to, to: edge.from }] })}
        />
      )}
    </Frame>
  )
}

export function NodePanel({
  b,
  apply,
  node,
  close,
  remove,
}: EditProps & { node: RouteNode; close: () => void; remove: () => void }) {
  const nameOfNode = useNodeNames(b)
  const [target, setTarget] = useState<string>()
  const [isBoth, setBoth] = useState(true)
  const set = (next: Partial<RouteNode>) =>
    apply({ ...b, nodes: b.nodes.map((n) => (n === node ? { ...n, ...next } : n)) })
  const links = b.edges.filter((e) => e.from === node.id)
  function connect() {
    const end = b.nodes.find((n) => n.id === target)
    if (!end) return
    const edge: Edge = {
      from: node.id,
      to: end.id,
      kind: node.level === end.level ? 'walk' : 'stairs',
      distance: length(node, end),
    }
    const known = new Set(b.edges.map((e) => e.from + '>' + e.to))
    const next = (isBoth ? [edge, { ...edge, from: end.id, to: node.id }] : [edge]).filter(
      (e) => !known.has(e.from + '>' + e.to)
    )
    if (next.length) apply({ ...b, edges: b.edges.concat(next) })
    setTarget(undefined)
  }
  return (
    <Frame title={`Точка №${b.nodes.indexOf(node) + 1}`} hint={floorText(node.level)} close={close}>
      <Pick
        label="Куда ведёт"
        items={b.objects.filter((o) => o.level === node.level)}
        value={node.object}
        empty="Просто точка пути"
        describe={describeObject(b)}
        save={(object) => set({ object })}
      />
      <CheckboxInput
        label="Закрытая зона"
        description="Маршруты сюда не заходят"
        value={!!node.private}
        onChange={(on) => set({ private: on || undefined })}
      />
      <VStack gap={2}>
        <Text weight="medium">Новая связь</Text>
        <Pick
          label="С точкой"
          items={b.nodes.filter((n) => n.id !== node.id)}
          value={target}
          empty="Номер, этаж или комната"
          describe={(n) => nameOfNode(n.id)}
          save={setTarget}
        />
        <CheckboxInput label="В обе стороны" value={isBoth} onChange={setBoth} />
        <Button
          label="Соединить"
          icon={<Plus size={16} />}
          width="100%"
          isDisabled={!target}
          onClick={connect}
        />
      </VStack>
      {links.length > 0 && (
        <VStack gap={2}>
          <Text weight="medium">Отсюда можно пройти</Text>
          {links.map((e, i) => (
            <More
              key={e.to + i}
              title={[nameOfNode(e.to), KINDS[e.kind], isClosed(e) && 'закрыто'].filter(Boolean).join(' · ')}
            >
              {() => <Direction b={b} apply={apply} edge={e} />}
            </More>
          ))}
        </VStack>
      )}
      <More title="Точное положение">
        {() => (
          <Pair>
            <Num label="X, м" value={node.x} save={(x) => set({ x })} />
            <Num label="Y, м" value={node.y} save={(y) => set({ y })} />
          </Pair>
        )}
      </More>
      <Button label="Удалить точку и связи" icon={<Trash2 size={16} />} width="100%" onClick={remove} />
    </Frame>
  )
}

export interface Trial {
  from?: string
  to?: string
  variant: number
}
/** The routes a student would get, over the draft. */
export function RouteTest({
  b,
  trial,
  setTrial,
  paths,
}: {
  b: Building
  trial: Trial
  setTrial: (trial: Trial) => void
  paths: Path[]
}) {
  const nameOfNode = useNodeNames(b)
  const describe = (n: RouteNode) => nameOfNode(n.id)
  return (
    <VStack gap={2}>
      <Text weight="medium">Проверить маршрут</Text>
      <Pick
        label="Откуда"
        items={b.nodes}
        value={trial.from}
        empty="Точка или комната"
        describe={describe}
        save={(from) => setTrial({ ...trial, from, variant: 0 })}
      />
      <Pick
        label="Куда"
        items={b.nodes}
        value={trial.to}
        empty="Точка или комната"
        describe={describe}
        save={(to) => setTrial({ ...trial, to, variant: 0 })}
      />
      {trial.from && trial.to && !paths.length && <Note>Пути нет: проверьте связи и закрытые проходы</Note>}
      {paths.length > 0 && (
        <List aria-label="Маршруты">
          {paths.map((path, i) => (
            <ListItem
              key={i}
              label={variantName(path)}
              description={metres(path.distance)}
              isSelected={i === trial.variant}
              onClick={() => setTrial({ ...trial, variant: i })}
            />
          ))}
        </List>
      )}
    </VStack>
  )
}
