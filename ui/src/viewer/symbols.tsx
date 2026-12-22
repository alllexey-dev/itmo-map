import type { SVGProps } from 'react'
import {
  Armchair,
  ArrowUpDown,
  Banknote,
  Bike,
  BookOpen,
  Building2,
  CalendarClock,
  Coffee,
  Cross,
  DoorOpen,
  Droplet,
  Footprints,
  HeartPulse,
  Info,
  LampDesk,
  Landmark as Museum,
  Laptop,
  LogIn,
  MapPin,
  MicVocal,
  Plug,
  Presentation,
  Printer,
  Shirt,
  Sofa,
  Star,
  Users,
  Utensils,
  Wifi,
  BriefcaseBusiness,
  type LucideIcon,
} from 'lucide-react'
import type { Building } from '../model'
import { tone } from './catalog'

const icons = new Map<string, LucideIcon>(
  Object.entries({
    plug: Plug,
    socket: Plug,
    seat: Armchair,
    coffee: Coffee,
    book: BookOpen,
    droplet: Droplet,
    cooler: Droplet,
    wifi: Wifi,
    printer: Printer,
    cross: Cross,
    aid: Cross,
    door: DoorOpen,
    room: DoorOpen,
    star: Star,
    info: Info,
    lift: ArrowUpDown,
    stairs: Footprints,
    entrance: LogIn,
    food: Utensils,
    library: BookOpen,
    health: HeartPulse,
    student: Building2,
    desk: LampDesk,
    chair: Armchair,
    coworking: Laptop,
    hall: MicVocal,
    meeting: Presentation,
    office: BriefcaseBusiness,
    cloakroom: Shirt,
    toilet: Users,
    lounge: Sofa,
    museum: Museum,
    bike: Bike,
    atm: Banknote,
    '@booking': CalendarClock,
  })
)
function symbol(b: Building, k: string) {
  return icons.get(b.types?.[k]?.icon) ?? icons.get(k) ?? MapPin
}
export function tint(b: Building, k: string) {
  const color = b.types?.[k]?.color
  return color && /^#[a-f0-9]{6}$/i.test(color) ? color : 'var(--cat-' + tone(k) + ')'
}
export function PlaceIcon({ b, k }: { b: Building; k: string }) {
  return (
    <span className="place-icon" style={{ color: tint(b, k) }} aria-hidden="true">
      <Landmark b={b} kind={k} />
    </span>
  )
}

export function Landmark({ kind, b, ...props }: SVGProps<SVGSVGElement> & { kind: string; b: Building }) {
  const Icon = symbol(b, kind)
  if ((kind === 'stairs' || kind === 'toilet') && !b.types?.[kind]?.icon) {
    return (
      <svg
        viewBox="0 0 24 24"
        strokeWidth="2"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        {...props}
      >
        {kind === 'stairs' ? (
          <path d="M2 20H7V15H12V10H17V5H22 M3 11 10 4M4 4H10V10" />
        ) : (
          <>
            <path
              d="M1 7l2.4 10L6 10l2.5 7L11 7M22 8.5c-1-1.3-2-1.6-3.3-1.6-5.8 0-5.8 10.2 0 10.2 1.3 0 2.4-.3 3.3-1.6"
              strokeWidth="2.1"
            />
          </>
        )}
      </svg>
    )
  }
  return <Icon {...props} />
}
