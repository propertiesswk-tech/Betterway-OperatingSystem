// Where the office is and which internet connection is the office's own. Both are proof of a check-in, so neither may
// come from what the phone says about itself: the address is the one the server sees.
import net from 'node:net'
import type { FastifyRequest } from 'fastify'
import { config } from '../config'
import { q } from '../db'
import { isPrivateIp } from '../lib/net-guard'
import { isProdEnv, isTrustedProxyPeer } from '../lib/website-security'
import { bad, nowIso } from '../util'
import { BW_COMPANY_ADDRESS } from '../../shared/corporate-footer'

const DEFAULT_LAT = 25.2358
const DEFAULT_LNG = 55.3117
const DEFAULT_RADIUS_M = 600
/** The office router's own address range. The server only sees it when it runs inside the office. */
const OFFICE_LAN_PREFIX = '10.255.254.'
/** What the office Wi-Fi is called. It tells people what to join and proves nothing: a hotspot at home can have any name. */
const OFFICE_WIFI = ['Betterway_Mortgage', 'Betterway_Guest']

/** The names written under Branches when they are others, for example after a new router. */
function wifiNames(saved: unknown): string[] {
  const own = String(saved ?? '').split(/[,;\n]+/).map(s => s.trim()).filter(Boolean)
  return own.some(n => !OFFICE_WIFI.includes(n)) ? own : OFFICE_WIFI
}

/** What the app says about its Wi-Fi: the address the router gave this phone. Only a hint, because a phone can say anything. */
export const saysOfficeWifi = (network: unknown): boolean => {
  const n = (network ?? {}) as { wifi?: unknown; ip?: unknown }
  return n.wifi === true && net.isIPv4(String(n.ip ?? '')) && String(n.ip).startsWith(OFFICE_LAN_PREFIX)
}

export function metresBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2
  return Math.round(6371e3 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)))
}

const officeRow = () =>
  q.get<Record<string, any>>(`SELECT * FROM branches WHERE deleted_at IS NULL AND COALESCE(active, 1) = 1 ORDER BY COALESCE(is_head_office, 0) DESC, id ASC LIMIT 1`)

export function headOffice() {
  const row = officeRow()
  const [lat, lng, rad] = [Number(row?.gps_lat), Number(row?.gps_lng), Number(row?.geofence_radius_m)]
  const radius = Number.isFinite(rad) && rad >= 150 ? rad : DEFAULT_RADIUS_M
  return {
    code: String(row?.code || 'HQ'),
    name: String(row?.name || 'Betterway Mortgages head office'),
    address: String(row?.address || BW_COMPANY_ADDRESS),
    wifi_ssid: wifiNames(row?.wifi_ssid).join(' or '),
    latitude: Number.isFinite(lat) && lat !== 0 ? lat : DEFAULT_LAT,
    longitude: Number.isFinite(lng) && lng !== 0 ? lng : DEFAULT_LNG,
    geofence_radius_m: radius,
    geofenceRadiusM: radius,
    geofence_lock_enabled: true,
  }
}
export type HeadOffice = ReturnType<typeof headOffice>

// Cloudflare's published edge addresses. A request that comes through them carries the visitor's address in
// CF-Connecting-IP; a request that goes around them could have that header typed in by anyone.
const CLOUDFLARE = new net.BlockList()
for (const range of ['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22', '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32']) {
  const [base, bits] = range.split('/') as [string, string]
  CLOUDFLARE.addSubnet(base, Number(bits), base.includes(':') ? 'ipv6' : 'ipv4')
}
const isCloudflare = (ip: string) => CLOUDFLARE.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4')

/** The internet address this request really came from. Null when it cannot be known for certain. */
export function provenAddress(req: FastifyRequest): string | null {
  const clean = (s: unknown) => String(s ?? '').trim().replace(/^::ffff:/i, '')
  const peer = clean(req.raw?.socket?.remoteAddress || req.ip)
  if (!config.trustProxy || !isTrustedProxyPeer(peer)) return net.isIP(peer) ? peer : null
  // Each proxy adds the address it saw at the end; whatever the sender wrote stands before it.
  const last = clean(req.headers['x-forwarded-for']).split(',').map(clean).filter(ip => net.isIP(ip) && !isPrivateIp(ip)).at(-1)
  if (!last) return null
  if (!isCloudflare(last)) return last
  const visitor = clean(req.headers['cf-connecting-ip'])
  return config.behindCloudflare && net.isIP(visitor) ? visitor : null
}

/** One office line: the address itself, or for IPv6 the first half, because phones change the second half every day. */
export function networkOf(ip: string): string {
  if (!net.isIPv6(ip)) return ip
  const [head = '', tail = ''] = ip.toLowerCase().split('%')[0]!.split('::')
  const a = head ? head.split(':') : []
  const b = tail ? tail.split(':') : []
  const full = ip.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a
  return `${full.slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':')}::/64`
}

export const officeNetworks = (): string[] =>
  String(officeRow()?.wifi_public_ips ?? '')
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(x => (net.isIP(x) ? networkOf(x) : x.toLowerCase()))

export function onOfficeNetwork(req: FastifyRequest): boolean {
  const ip = provenAddress(req)
  return !!ip && (ip.startsWith(OFFICE_LAN_PREFIX) || officeNetworks().includes(networkOf(ip)))
}

/** Adds or removes an office internet address. Returns the new list. */
export function changeOfficeNetworks(address: string, add: boolean): string[] {
  const row = officeRow()
  if (!row) throw bad('Add the office under Branches first')
  const ip = address.trim().replace(/\/64$/, '')
  if (add) {
    if (!net.isIP(ip)) throw bad('Enter the internet address of the office, for example 203.0.113.10')
    if (isProdEnv() && isPrivateIp(ip)) throw bad('This is an address inside a Wi-Fi. The server needs the office’s internet address.')
    if (isCloudflare(ip)) throw bad('This address belongs to a delivery network that everybody uses. It cannot be the office.')
  }
  const it = net.isIP(ip) ? networkOf(ip) : address.trim().toLowerCase()
  const next = add ? [...new Set([...officeNetworks(), it])] : officeNetworks().filter(x => x !== it)
  if (next.length > 10) throw bad('Remove an old address first. Ten are kept at most.')
  q.run(`UPDATE branches SET wifi_public_ips = ?, updated_at = ? WHERE id = ?`, next.join(', '), nowIso(), row.id)
  return next
}
