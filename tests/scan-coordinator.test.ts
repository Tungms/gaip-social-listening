import { afterEach, describe, expect, it } from 'vitest'
import { ScanCoordinator } from '../src/scheduler/scan-coordinator.ts'

const original = process.env.GCP_ACCESS_TOKEN
afterEach(() => { if (original === undefined) delete process.env.GCP_ACCESS_TOKEN; else process.env.GCP_ACCESS_TOKEN = original })

describe('scan coordination', () => {
  it('excludes other instances and only releases the matching generation; slot claims survive new instances', async () => {
    process.env.GCP_ACCESS_TOKEN = 'test-token'
    const objects = new Map<string, string>()
    let next = 0
    const mock: typeof fetch = async (input, init) => {
      const url = new URL(String(input))
      if (init?.method === 'POST') {
        const name = url.searchParams.get('name')!
        if (objects.has(name)) return new Response('', { status: 412 })
        const generation = String(++next)
        objects.set(name, generation)
        return Response.json({ generation })
      }
      const name = decodeURIComponent(url.pathname.split('/o/')[1]!)
      if (objects.get(name) !== url.searchParams.get('ifGenerationMatch')) return new Response('', { status: 412 })
      objects.delete(name)
      return new Response(null, { status: 204 })
    }
    const first = new ScanCoordinator('bucket', mock)
    const second = new ScanCoordinator('bucket', mock)
    const [owner, other] = await Promise.all([first.acquire(), second.acquire()])
    expect(owner).toBeTruthy()
    expect(other).toBeNull()
    await expect(second.release('999')).rejects.toThrow()
    expect(await second.acquire()).toBeNull()
    expect(await first.claimSlot('5m-2026-12-18T04:00:00.000Z')).toBe(true)
    await first.release(owner!)
    expect(await second.claimSlot('5m-2026-12-18T04:00:00.000Z')).toBe(false)
    expect(await second.claimSlot('5m-2026-12-18T04:05:00.000Z')).toBe(true)
    expect(await second.acquire()).toBeTruthy()
  })
})
