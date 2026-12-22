import { configureSite, type NavService } from '@itmo-widgets/frame'

/** Where the UI is served: `/`, or a prefix such as `/map/` that the proxy strips (MAP_BASE). */
const BASE = import.meta.env.BASE_URL
const SITE = 'https://widgets.alllexey.dev'

/** The address of a page, an API method or a file of this service: `at('api/me')`. */
export const at = (path = '') => BASE + path
/** The path of the open page inside the service: `/`, `/editor`, `/p/<id>`. */
export const route = () =>
  '/' + (location.pathname.startsWith(BASE) ? location.pathname.slice(BASE.length) : '')

/** Under a prefix the map is a service of the site: anyone may look, the site knows who came. */
export const ON_SITE = BASE !== '/'

export const MAP: NavService = { id: 'map', name: 'Карта', path: BASE }

// On a domain of its own the service has no `/app/` and no `/api/nav`: the header leads to the site.
if (BASE === '/') configureSite(SITE)
