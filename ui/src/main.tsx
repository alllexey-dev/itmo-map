import '@itmo-widgets/frame/styles.css'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { AppShell } from '@astryxdesign/core/AppShell'
import { Button } from '@astryxdesign/core/Button'
import { useMediaQuery } from '@astryxdesign/core/hooks'
import { HStack } from '@astryxdesign/core/Stack'
import { Token } from '@astryxdesign/core/Token'
import {
  AccountMenu,
  forgetNav,
  FrameProviders,
  Header,
  signOut,
  siteUrl,
  start,
  useNav,
  type Account,
} from '@itmo-widgets/frame'
import { PenLine } from 'lucide-react'
import { api, load, LoginNeeded, type Actor, type Catalog, type Entry } from './api'
import { at, MAP, ON_SITE, route } from './base'
import { lastBuilding, ordered, pickEntry, rememberBuilding } from './entry'
import Login from './Login'
import type { Building } from './model'
import { Failed, Forbidden, Loading, NoPlan } from './States'
import { isObject, placeLink } from './viewer/catalog'
import type { Place } from './viewer/routes'
import Viewer from './viewer/Viewer'

const EditorPage = lazy(() => import('./editor/EditorPage'))
const query = new URLSearchParams(location.search)
const requested = query.get('building')
const last = lastBuilding()
function readLocation() {
  if (!route().startsWith('/p/')) return query.get('focus') || undefined
  try {
    return decodeURIComponent(route().slice(3))
  } catch {
    return 'invalid-link'
  }
}
const initialId = readLocation()
const editing = route() === '/editor'

const roles = { viewer: '', editor: 'Редактор', moderator: 'Модератор', admin: 'Администратор' }
/** On a domain of its own the service has its own session; on the site the header knows the visitor. */
function useAccount(actor?: Actor | null): Account | undefined {
  const user = useNav()?.user
  return useMemo(() => {
    if (!actor || actor.demo || ON_SITE) return undefined
    const role = roles[actor.role]
    return {
      name: user?.name ?? (role || 'Вход выполнен'),
      role: user ? role : undefined,
      profileHref: siteUrl('/app/me'),
      devicesHref: siteUrl('/app/me/devices'),
      onSignOut: async () => {
        await api('api/logout', {})
        if (user) {
          await signOut()
          forgetNav()
        }
        location.assign(at())
      },
    }
  }, [actor, user])
}

const guest: Actor = { role: 'viewer', demo: false }

function App() {
  const [actor, setActor] = useState<Actor | null>()
  const [catalog, setCatalog] = useState<Catalog>()
  const [error, setError] = useState('')
  const account = useAccount(actor)
  useEffect(() => {
    void (async () => {
      try {
        // A plan opens even while the site cannot tell who came: then nobody edits.
        const me = api<Actor>('api/me')
        const list = () => api<Catalog>('app/v2/manifest.json')
        // On the site the plan is open to everyone, so it does not wait for the answer about the visitor.
        const early = ON_SITE ? list() : undefined
        early?.catch(() => {})
        setActor(await (ON_SITE ? me.catch(() => guest) : me))
        const next = await (early ?? list())
        if (next.schema !== 2) throw new Error('Формат плана изменился. Обновите страницу.')
        setCatalog({ ...next, buildings: ordered(next.buildings) })
      } catch (e) {
        if (e instanceof LoginNeeded) setActor(null)
        else setError((e as Error).message)
      }
    })()
  }, [])
  if (error) return <Failed message={error} account={account} />
  if (actor === null) return <Login />
  if (!catalog || !actor) return <Loading label="Загружаем карту" account={account} />
  if (editing && actor.role === 'viewer') return <Forbidden account={account} />
  const entry = pickEntry(catalog.buildings, requested, last)
  if (!entry) return <NoPlan account={account} isKnown={!!requested} />
  const page = { actor, entry, catalog, account }
  return editing ? (
    <Suspense fallback={<Loading label="Открываем редактор" account={account} />}>
      <EditorPage {...page} initialId={initialId} />
    </Suspense>
  ) : (
    <MapPage {...page} />
  )
}

export type PageProps = { actor: Actor; entry: Entry; catalog: Catalog; account?: Account }
function MapPage({ actor, entry, catalog, account }: PageProps) {
  const [building, set] = useState<Building>()
  const [error, setError] = useState('')
  const [focus, setFocus] = useState(initialId)
  // On a phone the map owns the screen: the account and the services live in its search bar.
  const isPhone = useMediaQuery('(max-width: 760px)')
  useEffect(() => {
    document.title = entry.name + ' · Карта кампуса'
    rememberBuilding(entry.id)
    load(entry)
      .then(set)
      .catch((e: Error) => setError(e.message))
  }, [entry])
  const onSelect = useCallback((place?: Place) => setFocus(isObject(place) ? place.id : undefined), [])
  const linkTo = useCallback(
    (place: Place) => placeLink(location.origin + at().slice(0, -1), building!, place),
    [building]
  )
  if (error) return <Failed message={error} account={account} />
  if (!building) return <Loading label="Загружаем план" account={account} />
  const params = new URLSearchParams({ building: entry.id, ...(focus && { focus }) })
  return (
    <AppShell
      contentPadding={0}
      variant="section"
      topNav={
        isPhone ? undefined : (
          <Header
            current={MAP}
            account={account}
            end={
              <HStack gap={2} vAlign="center">
                {actor.demo && <Token label="Демо" />}
                {actor.role !== 'viewer' && (
                  <Button
                    label="Редактировать"
                    variant="ghost"
                    size="sm"
                    icon={<PenLine size={16} />}
                    href={at('editor?' + params)}
                  />
                )}
              </HStack>
            }
          />
        )
      }
    >
      <Viewer
        building={building}
        initialId={initialId}
        demo={actor.demo}
        buildings={catalog.buildings.map((b) => ({
          id: b.id,
          name: b.name,
          href: at('?building=' + encodeURIComponent(b.id)),
        }))}
        linkTo={linkTo}
        account={<AccountMenu withServices={MAP} account={account} />}
        onSelect={onSelect}
      />
    </AppShell>
  )
}

start(
  <FrameProviders>
    <App />
  </FrameProviders>
)
