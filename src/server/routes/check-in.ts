// The photo task, the approvals page and the office network. Checking in itself is /api/v1/attendance/checkin.
import type { FastifyPluginAsync } from 'fastify'
import type { SessionUser } from '../auth'
import { checkInBoard, checkInPhoto, decideCheckIn, givePhoneKey, keepsNetwork, likelyOfficeNetworks, newPhotoTask, officeNetworkChanged, readPlace } from '../domain/check-in'
import { visitBoard } from '../domain/field-visits'
import { changeOfficeNetworks, headOffice, metresBetween, officeNetworks, onOfficeNetwork, provenAddress } from '../domain/office-place'
import { bad, forbidden, todayStr } from '../util'
import { kmText } from '../../shared/check-in'
import { body, idOf } from './helpers'
import { canSeeTeamDay, roleOf } from './staff-day'

const A = '/api/v1/attendance'
const mayApprove = (user: SessionUser) => !user.party_id && (roleOf(user) === 'OWNER' || canSeeTeamDay(user))

export const checkInRoutes: FastifyPluginAsync = async app => {
  /** One hand sign for one photo. It also gives this phone the key it is known by. */
  app.get(`${A}/photo-task`, { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (req.user!.party_id) throw forbidden('Staff only')
    const phoneKey = givePhoneKey(req, reply)
    reply.header('cache-control', 'no-store')
    return { ok: true, task: { ...newPhotoTask(req.user!.id), ...(phoneKey ? { phoneKey } : {}) } }
  })

  app.get(`${A}/photo/:id`, async (req, reply) => {
    const jpeg = await checkInPhoto(req.user!, idOf((req.params as { id: string }).id))
    return reply.header('content-type', 'image/jpeg').header('cache-control', 'private, no-store').header('x-content-type-options', 'nosniff').send(jpeg)
  })

  app.get(`${A}/approvals`, async req => {
    const user = req.user!
    if (!mayApprove(user)) throw forbidden('This page is for the people who approve check-ins')
    const asked = String((req.query as { date?: string }).date ?? '')
    const date = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : todayStr()
    const checkIns = checkInBoard(user, date)
    const visits = visitBoard(user, date)
    const known = officeNetworks()
    return {
      ok: true,
      date,
      today: todayStr(),
      checkIns,
      visits,
      count: checkIns.waiting.length + visits.waiting.length,
      network: keepsNetwork(user) ? { known, here: provenAddress(req), here_is_office: onOfficeNetwork(req), likely: likelyOfficeNetworks(known) } : null,
    }
  })

  app.post(`${A}/approvals/:id`, async req => {
    const b = body<{ approve?: boolean; note?: string; timeAgreed?: boolean; acceptPhone?: boolean }>(req)
    if (typeof b.approve !== 'boolean') throw bad('Choose an answer')
    const checkIn = decideCheckIn(req, idOf((req.params as { id: string }).id), {
      approve: b.approve,
      note: String(b.note ?? '').slice(0, 500),
      timeAgreed: b.timeAgreed === true,
      acceptPhone: b.acceptPhone === true,
    })
    return { ok: true, checkIn }
  })

  /** The office's own internet address. Added from inside the office only, so nobody makes their home the office. */
  app.post(`${A}/office-network`, async req => {
    const user = req.user!
    if (!keepsNetwork(user)) throw forbidden('Only the Owners and the Office Admin keep the office internet')
    const b = body<{ remove?: string; address?: string; lat?: number; lng?: number; accuracy_m?: number; mocked?: boolean }>(req)
    let known: string[]
    if (b.remove) {
      known = changeOfficeNetworks(String(b.remove), false)
    } else {
      const address = b.address ? String(b.address) : provenAddress(req)
      if (!address) throw bad('The address of this connection cannot be seen. Join the office Wi-Fi and try again.')
      if (b.address) {
        // A suggestion: colleagues scanned the reception code from this address.
        if (!likelyOfficeNetworks(officeNetworks()).some(l => l.address === address)) throw bad('Add the office internet from a phone or computer in the office')
      } else {
        const place = readPlace(user, b, req)
        if (!place) throw bad('Switch on the location, so the server sees that you are in the office')
        const office = headOffice()
        const away = metresBetween(place.lat, place.lng, office.latitude, office.longitude) - Math.min(place.accuracyM ?? 0, 1000)
        if (away > office.geofenceRadiusM) throw bad(`You are about ${kmText(away)} from the office. Add its internet when you are there.`)
      }
      known = changeOfficeNetworks(address, true)
    }
    officeNetworkChanged(req, known, b.remove ? 'removed' : 'added')
    return { ok: true, known }
  })
}
