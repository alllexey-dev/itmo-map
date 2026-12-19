import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Eye, History, LogOut, Map, PenTool, Upload, Undo2, X, Save } from 'lucide-react'
import type { Building } from './model'
import { api, load, LoginNeeded, type Actor, type Catalog, type Entry, type Work, type Report } from './api'
import Viewer from './viewer/Viewer'
import Editor from './editor/Editor'
import Login from './Login'
import './shell.css'

const requested = new URL(location.href).searchParams.get('building')
function readLocation() {
  if (!location.pathname.startsWith('/p/'))
    return new URL(location.href).searchParams.get('focus') || undefined
  try {
    return decodeURIComponent(location.pathname.slice(3))
  } catch {
    return 'invalid-link'
  }
}
const initialId = readLocation()
const editing = location.pathname === '/editor'
function Page({ message }: { message: string }) {
  return (
    <main className="portal">
      <article>
        <span className="brand">
          <Map /> ITMO.Widgets
        </span>
        <h2>{message}</h2>
        <a href="/">К карте</a>
      </article>
    </main>
  )
}
function App() {
  const [actor, setActor] = useState<Actor | null>()
  const [catalog, setCatalog] = useState<Catalog>()
  const [error, setError] = useState('')
  useEffect(() => {
    void (async () => {
      try {
        const me = await api<Actor>('/api/me')
        setActor(me)
        const cat = await api<Catalog>('/app/v2/manifest.json')
        if (cat.schema !== 2) throw new Error('Обновите приложение для этой карты')
        setCatalog(cat)
      } catch (e) {
        if (e instanceof LoginNeeded) setActor(null)
        else setError(String(e))
      }
    })()
  }, [])
  if (error) return <Page message={error} />
  if (actor === null) return <Login />
  if (!catalog || !actor) return <Page message="Загрузка…" />
  if (editing && actor.role === 'viewer') return <Page message="Нет доступа к редактору" />
  const entry = requested ? catalog.buildings.find((b) => b.id === requested) : catalog.buildings[0]
  if (!entry) return <Page message="Нет опубликованного плана" />
  return <Shell actor={actor} entry={entry} catalog={catalog} />
}

function summary(old: Building, b: Building) {
  const before = new globalThis.Map(old.objects.map((o) => [o.id, JSON.stringify(o)]))
  let added = 0,
    changed = 0
  for (const o of b.objects) {
    if (!before.has(o.id)) added++
    else if (before.get(o.id) !== JSON.stringify(o)) changed++
    before.delete(o.id)
  }
  return 'Добавлено: ' + added + ' · Изменено: ' + changed + ' · Удалено: ' + before.size
}
function Shell({ actor, entry, catalog }: { actor: Actor; entry: Entry; catalog: Catalog }) {
  const endpoint = '/api/work/' + encodeURIComponent(entry.id)
  const [work, set] = useState<Work>()
  const [building, update] = useState<Building>()
  const [preview, toggle] = useState(false)
  const [error, warn] = useState(''),
    [note, write] = useState('')
  const [saving, wait] = useState(false)
  const [submitted, submittedAt] = useState(0)
  const [panel, open] = useState<'publish' | 'history' | 'conflicts'>()
  const dialog = useRef<HTMLDialogElement>(null)
  const dirty = !!work && work.draft.plan !== building
  const stale = work && work.draft.base !== work.revision
  const busy = useRef(false)
  const canPublish = actor.role === 'admin' || actor.role === 'moderator'
  const viewURL = '/?building=' + encodeURIComponent(entry.id)
  useEffect(() => {
    if (editing)
      api<Work>(endpoint)
        .then((w) => {
          set(w)
          update(w.draft.plan)
        })
        .catch((e) => warn(e.message))
    else
      load(entry)
        .then(update)
        .catch((e) => warn(e.message))
  }, [entry, endpoint])
  useEffect(() => {
    if (!dirty || !building || !work) return
    const stop = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', stop)
    const t = error || stale || saving ? undefined : window.setTimeout(() => void save(), 800)
    return () => {
      window.removeEventListener('beforeunload', stop)
      window.clearTimeout(t)
    }
  }, [building, dirty, work, error, stale, saving])
  useEffect(() => {
    if (panel) dialog.current?.showModal()
    else dialog.current?.close()
  }, [panel])
  async function save() {
    if (!building || !work || busy.current) return
    busy.current = true
    wait(true)
    try {
      const draft = { ...work.draft, plan: building }
      const r = await api<{ version: number; report: Report }>(endpoint, { action: 'save', draft })
      set({ ...work, draft: { ...draft, version: r.version }, report: r.report })
      warn('')
    } catch (e) {
      warn((e as Error).message)
    } finally {
      busy.current = false
      wait(false)
    }
  }
  async function act(action: string, to = 0, request = '') {
    if (!work || busy.current) return
    if (
      !['publish', 'submit', 'take'].includes(action) &&
      !confirm(action === 'discard' ? 'Удалить черновик?' : 'Применить изменения к опубликованной карте?')
    )
      return
    busy.current = true
    wait(true)
    try {
      await api(endpoint, {
        action,
        to,
        request,
        base: work.draft.base,
        version: work.draft.version,
        note: note.trim() || 'Изменение плана',
        confirm: true,
      })
      if (action === 'submit') {
        submittedAt(work.draft.version)
        return
      }
      location.reload()
    } catch (e) {
      open(undefined)
      warn((e as Error).message)
      busy.current = false
      wait(false)
    }
  }
  if (!building) return <Page message={error || 'Открываем план…'} />
  const report = work?.report
  const outstanding = dirty || saving || !!work?.draft.version
  return (
    <>
      <header className="top">
        <a className="brand" href={viewURL}>
          <Map />
          <span>ITMO.Map</span>
        </a>
        <select
          aria-label="Корпус"
          value={entry.id}
          onChange={(e) =>
            location.assign((editing ? '/editor' : '/') + '?building=' + encodeURIComponent(e.target.value))
          }
        >
          {catalog.buildings.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        {actor.demo && <small>Демо</small>}
        <div className="spacer" />
        {preview ? (
          <button onClick={() => toggle(false)}>
            <Undo2 />
            Вернуться
          </button>
        ) : editing && work ? (
          <>
            <span className="savestate">
              {saving
                ? 'Сохранение…'
                : dirty
                  ? 'Не сохранено'
                  : work.draft.version
                    ? 'Черновик сохранён'
                    : 'Версия ' + entry.revision}
            </span>
            {dirty && (
              <button title="Сохранить" onClick={save} disabled={saving}>
                <Save />
              </button>
            )}
            {work.conflicts?.length ? (
              <button onClick={() => open('conflicts')}>Конфликты: {work.conflicts.length}</button>
            ) : null}
            <button title="История" onClick={() => open('history')}>
              <History />
            </button>
            <button title="Предпросмотр" onClick={() => toggle(true)}>
              <Eye />
            </button>
            {!canPublish && (
              <button
                className="cta"
                disabled={
                  dirty || saving || !!stale || !work.draft.version || submitted === work.draft.version
                }
                onClick={() => void act('submit')}
              >
                {submitted && submitted === work.draft.version ? 'Отправлено' : 'На проверку'}
              </button>
            )}
            {canPublish && (
              <button
                className="cta"
                title="Опубликовать"
                disabled={dirty || saving || !!stale || !work.draft.version}
                onClick={() => open('publish')}
              >
                <Upload />
                <span>Опубликовать</span>
              </button>
            )}
          </>
        ) : actor.role !== 'viewer' ? (
          <a
            className="cta"
            href={'/editor' + viewURL.slice(1) + (initialId ? '&focus=' + encodeURIComponent(initialId) : '')}
          >
            <PenTool />
            <span>Редактор</span>
          </a>
        ) : null}
        {!actor.demo && (
          <button
            title="Выйти"
            onClick={async () => {
              try {
                await api('/api/logout', {})
              } finally {
                location.reload()
              }
            }}
          >
            <LogOut />
          </button>
        )}
      </header>
      {editing && work && (
        <div
          inert={preview}
          style={preview ? { visibility: 'hidden', position: 'absolute', inset: '56px 0 0' } : undefined}
        >
          <Editor
            initialId={initialId}
            building={building}
            base={work.current}
            source={work.source}
            admin={actor.role === 'admin'}
            onChange={update}
            preview={() => toggle(true)}
          />
        </div>
      )}
      {(!editing || preview) && <Viewer building={building} initialId={initialId} preview={preview} />}
      {(error || stale) && (
        <div className="problem" role="alert">
          {error || 'Карта изменилась. Перенесите изменения из черновика или сбросьте его в истории.'}
          <button
            onClick={() => {
              const a = document.createElement('a')
              a.href = URL.createObjectURL(new Blob([JSON.stringify(building)], { type: 'application/json' }))
              a.download = 'draft.json'
              a.click()
              URL.revokeObjectURL(a.href)
            }}
          >
            Скачать копию
          </button>
        </div>
      )}
      {work && (
        <dialog className="review" ref={dialog} onClose={() => open(undefined)}>
          <button title="Закрыть" className="close" onClick={() => open(undefined)}>
            <X />
          </button>
          {panel === 'history' && (
            <>
              <h2>История публикаций</h2>
              {work.reviews?.map((id) => (
                <button key={id} disabled={outstanding} onClick={() => void act('take', 0, id)}>
                  Взять на проверку · {id.slice(0, 6)}
                </button>
              ))}
              {work.draft.version > 0 && (
                <button disabled={saving} onClick={() => void act('discard')}>
                  Удалить свой черновик
                </button>
              )}
              {work.history.map((h, i) => (
                <section key={h.number}>
                  <b>
                    v{h.number} · {h.note}
                  </b>
                  <p>{new Date(h.when).toLocaleString('ru')}</p>
                  {canPublish && (
                    <div>
                      {i > 0 && (
                        <button disabled={outstanding} onClick={() => void act('rollback', h.number)}>
                          Вернуть версию
                        </button>
                      )}
                      {i < work.history.length - 1 && (
                        <button disabled={outstanding} onClick={() => void act('revert', h.number)}>
                          Отменить правку
                        </button>
                      )}
                    </div>
                  )}
                </section>
              ))}
            </>
          )}
          {panel === 'conflicts' && (
            <>
              <h2>Обновления источника</h2>
              <p>Сохранены локальные значения. Сверьте расхождения и внесите поправки в черновик.</p>
              {work.conflicts?.map((c, i) => (
                <section key={i}>
                  <b>
                    {c.id} · {c.field}
                  </b>
                  <p>В плане: {JSON.stringify(c.local)?.slice(0, 320)}</p>
                  <p>В источнике: {JSON.stringify(c.incoming)?.slice(0, 320)}</p>
                </section>
              ))}
            </>
          )}
          {panel === 'publish' && report && (
            <>
              <h2>Публикация плана</h2>
              <p>{summary(work.current, building)}</p>
              <p>
                Проверьте проходы, удалённые объекты и привязки мест. Новая версия заменит текущий план для
                всех пользователей.
              </p>
              {report.errors.map((e, i) => (
                <p key={i} role="alert">
                  {e}
                </p>
              ))}
              {report.warnings.length > 0 && (
                <details>
                  <summary>Предупреждения: {report.warnings.length}</summary>
                  {report.warnings.map((w, i) => (
                    <p key={i}>{w}</p>
                  ))}
                </details>
              )}
              <input
                placeholder="Что изменилось?"
                aria-label="Комментарий к версии"
                value={note}
                maxLength={500}
                onChange={(e) => write(e.target.value)}
              />
              <button
                className="cta"
                disabled={saving || !!report.errors.length}
                onClick={() => void act('publish')}
              >
                Подтвердить публикацию
              </button>
            </>
          )}
        </dialog>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
