// A phone for the tests: it keeps its own key, takes a new live photo each time and sends a real-looking location.
import crypto from 'node:crypto'
import { createCanvas } from '@napi-rs/canvas'

type App = { inject: (o: any) => Promise<any> }
export const OFFICE = { latitude: 25.2358, longitude: 55.3117 }

/** A new picture every time: blocks in random greys, like no other photo. */
export function testPhoto(look: 'normal' | 'dark' | 'blank' = 'normal'): string {
  const c = createCanvas(480, 640)
  const g = c.getContext('2d')
  g.fillStyle = look === 'dark' ? '#050505' : '#808080'
  g.fillRect(0, 0, 480, 640)
  if (look === 'normal') {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) {
      const v = crypto.randomInt(256)
      g.fillStyle = `rgb(${v},${v},${v})`
      g.fillRect((x * 480) / 9, y * 80, 54, 80)
    }
  }
  return c.toBuffer('image/jpeg', 90).toString('base64')
}

export interface TestPhone {
  headers: Record<string, string>
  /** What the app adds to every check-in: a new photo and an exact, real location at the office (or `at`). */
  proof: (at?: Partial<typeof OFFICE>, photo?: string) => Promise<Record<string, unknown>>
  post: (url: string, payload: object, more?: object) => Promise<any>
}

/** `who` is the signed-in person's headers; `key` makes it a phone that somebody else used before. */
export async function testPhone(app: App, who: Record<string, string>, key?: string): Promise<TestPhone & { key: string }> {
  const headers: Record<string, string> = { ...who, 'x-bw-client': 'native', ...(key ? { 'x-bw-phone': key } : {}) }
  const task = async () => (await app.inject({ method: 'GET', url: '/api/v1/attendance/photo-task', headers })).json().task
  if (!key) headers['x-bw-phone'] = (await task()).phoneKey
  return {
    headers,
    key: headers['x-bw-phone']!,
    proof: async (at = OFFICE, photo = testPhoto()) => ({
      ...OFFICE, ...at, latitude: (at.latitude ?? OFFICE.latitude) + crypto.randomInt(900) / 1e7, accuracy_m: 12, mocked: false, photo, photoToken: (await task()).token, phoneName: 'Test phone',
    }),
    post: (url, payload, more = {}) => app.inject({ method: 'POST', url, headers, payload, ...more }),
  }
}
