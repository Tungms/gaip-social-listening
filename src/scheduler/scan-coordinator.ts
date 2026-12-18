import { randomUUID } from 'node:crypto'
import { hostname } from 'node:os'
import { AccessTokenProvider } from '../storage/gcp-auth.ts'

/** Coordinates scan ownership and completed hourly slots in GCS. */
export class ScanCoordinator {
  private readonly tokens = new AccessTokenProvider()
  constructor(private readonly bucket: string, private readonly fetchImpl: typeof fetch = fetch) {}

  private async request(path: string, init: RequestInit): Promise<Response> {
    const token = await this.tokens.getAccessToken()
    if (!token) throw new Error('Không thể lấy thông tin xác thực GCS cho khóa quét.')
    return this.fetchImpl(`https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/${path}`, {
      ...init, headers: { ...init.headers, authorization: `Bearer ${token}` },
    })
  }

  private async create(name: string, value: object): Promise<string | null> {
    const token = await this.tokens.getAccessToken()
    if (!token) throw new Error('Không thể lấy thông tin xác thực GCS cho khóa quét.')
    const response = await this.fetchImpl(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(this.bucket)}/o?uploadType=media&ifGenerationMatch=0&name=${encodeURIComponent(name)}`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(value),
    })
    if (response.status === 412) return null
    if (!response.ok) throw new Error(`Không thể tạo khóa hoặc mốc quét GCS (HTTP ${response.status}).`)
    const result: { generation?: string } = await response.json()
    if (!result.generation) throw new Error('GCS không trả về generation; khóa được giữ lại để kiểm tra.')
    return result.generation
  }

  async acquire(): Promise<string | null> {
    return this.create('social-listening/scan-lock.json', {
      id: randomUUID(), revision: process.env.K_REVISION ?? 'local', instance: hostname(), pid: process.pid, startedAt: new Date().toISOString(),
    })
  }

  async claimHour(hour: string): Promise<boolean> {
    return (await this.create(`social-listening/scan-hours/${hour}.json`, { hour, claimedAt: new Date().toISOString() })) !== null
  }

  async release(generation: string): Promise<void> {
    const response = await this.request(`o/${encodeURIComponent('social-listening/scan-lock.json')}?ifGenerationMatch=${encodeURIComponent(generation)}`, { method: 'DELETE' })
    if (!response.ok) throw new Error(`Không thể giải phóng khóa quét generation ${generation} (HTTP ${response.status}).`)
  }
}
