// Live photos of the demo's invented people: drawn, never a photo of a real person.
import type { HandSign } from '../../shared/check-in'

const LOOKS: Record<string, { skin: string; hair: string; shirt: string; wall: string; long?: boolean }> = {
  'BW-006': { skin: '#c99872', hair: '#1f1a17', shirt: '#31506b', wall: '#d9d2c3' },
  'BW-007': { skin: '#b98258', hair: '#15110f', shirt: '#f2efe8', wall: '#9fb3a6' },
  'BW-008': { skin: '#dcb08c', hair: '#3a261c', shirt: '#0e6954', wall: '#c6ccd6', long: true },
}
const FINGERS: Record<HandSign, number> = { thumb: 0, one: 1, two: 2, three: 3, four: 4, open: 4 }

export async function demoPortrait(seat: string, sign: HandSign): Promise<string> {
  const { createCanvas } = await import('@napi-rs/canvas')
  const look = LOOKS[seat] ?? LOOKS['BW-007']!
  const c = createCanvas(480, 600)
  const g = c.getContext('2d')
  const oval = (x: number, y: number, rx: number, ry: number, fill: string) => {
    g.fillStyle = fill
    g.beginPath()
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    g.fill()
  }
  const bar = (x: number, y: number, w: number, h: number, fill: string, r = w / 2) => {
    g.fillStyle = fill
    g.beginPath()
    g.roundRect(x, y, w, h, r)
    g.fill()
  }
  g.fillStyle = look.wall
  g.fillRect(0, 0, 480, 600)
  bar(40, 60, 90, 130, 'rgba(255,255,255,0.45)', 6)
  // Shoulders, neck, hair, face.
  oval(215, 640, 200, 190, look.shirt)
  bar(180, 370, 70, 120, look.skin, 20)
  if (look.long) bar(105, 170, 220, 300, look.hair, 100)
  oval(215, 285, 98, 125, look.skin)
  g.save()
  g.beginPath()
  g.rect(80, 120, 270, 115)
  g.clip()
  oval(215, 265, 108, 128, look.hair)
  g.restore()
  for (const x of [178, 252]) oval(x, 285, 8, 9, '#201a17')
  g.strokeStyle = '#7d4a3a'
  g.lineWidth = 6
  g.beginPath()
  g.arc(215, 325, 34, 0.35, Math.PI - 0.35)
  g.stroke()
  // The hand with the sign that was asked for.
  const thumbOut = sign === 'open' || sign === 'thumb'
  bar(372, 400, 60, 200, look.shirt, 20)
  bar(355, 310, 94, 105, look.skin, 30)
  for (let i = 0; i < FINGERS[sign]; i++) bar(359 + i * 22, 215 + (i === 0 || i === 3 ? 18 : 0), 19, 120, look.skin)
  if (thumbOut) sign === 'thumb' ? bar(368, 225, 26, 110, look.skin) : bar(322, 300, 60, 24, look.skin, 12)
  g.fillStyle = 'rgba(7,14,26,0.6)'
  g.font = '18px sans-serif'
  g.fillText('DEMO', 20, 582)
  return `data:image/jpeg;base64,${c.toBuffer('image/jpeg', 86).toString('base64')}`
}
