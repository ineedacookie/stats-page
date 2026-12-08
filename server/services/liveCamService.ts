import { readFileSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { load } from 'cheerio'

import { LIVE_CAMS, type LiveCamDefinition } from '../config/liveCams.js'

interface CamSelectionBase {
  id: string
  title: string
  location: string
}

export type CamSelection =
  | (CamSelectionBase & { kind: 'youtube'; youtubeId: string })
  | (CamSelectionBase & { kind: 'hls'; hlsUrl: string })
  | Extract<LiveCamDefinition, { kind: 'snapshot' }>

type UserAddableCam = Extract<
  LiveCamDefinition,
  { kind: 'youtube-video' | 'youtube-channel' | 'hls' }
>

interface CacheEntry {
  selection: CamSelection | null
  resolvedAt: number
}

interface LiveCamServiceOptions {
  livenessTtlMs: number
  livenessTimeoutMs: number
  userCamsStoreFile: string
}

interface UserCamsStoreFile {
  version: 1 | 2
  added: LiveCamDefinition[]
  removedIds: string[]
}

interface AddCamOptions {
  title?: string
  location?: string
}

export type AddCamResult =
  | { ok: true; cam: LiveCamDefinition }
  | { ok: false; error: string }

const MAX_RECENT = 8
const MAX_RANDOM_RESOLUTION_ATTEMPTS = 2
const VERKADA_HLS_HOST = 'vstream.command.verkada.com'
const FISH_DOORBELL_HLS_HOST = 'visdeurbel.videostreams.nl'
const USER_CAMS_WRITE_TEMP_SUFFIX = '.tmp-write'
const USER_CAM_ID_PREFIX = 'user-'

const isCatCam = (cam: LiveCamDefinition): boolean => {
  const label = `${cam.id} ${cam.title}`
    .replace(/[_-]/g, ' ')
    .replace(/\b(?:sea lions?|tiger sharks?|tiger trout)\b/gi, '')
  return (
    /\b(?:cats?|catcams?|kittens?|kittencams?|felines?|tigers?|lions?|leopards?|cheetahs?|jaguars?|cougars?|pumas?|lynx(?:es)?|bobcats?|ocelots?|caracals?|servals?)\b/i.test(label) ||
    (cam.kind === 'youtube-channel' &&
      /^(?:explorecatslionstigers|kittenacademy|bigcatrescue)$/i.test(cam.handle)) ||
    (cam.kind === 'hls' &&
      cam.hlsUrl.startsWith('https://zssd-tiger.hls.camzonecdn.com/'))
  )
}

// A desktop browser UA is required — YouTube serves a stripped page (without the
// canonical live video) to unknown/bot agents.
const RESOLVE_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

const decodeEntities = (value: string): string =>
  value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&apos;/g, "'")
    .replace(/&rsquo;/g, '\u2019')
    .replace(/&lsquo;/g, '\u2018')
    .replace(/&ndash;/g, '\u2013')
    .replace(/&mdash;/g, '\u2014')

// Trim explore.org's boilerplate ("LIVE ..." prefix, "| explore.org" / "powered
// by EXPLORE.org" suffixes) so the on-screen label stays clean.
const cleanTitle = (raw: string): string =>
  decodeEntities(raw)
    .replace(/^\s*live\s+/i, '')
    .replace(/\s*\|\s*explore\.org\s*$/i, '')
    .replace(/\s*powered by\s+explore\.org\s*$/i, '')
    .trim()

export class LiveCamService {
  private readonly livenessTtlMs: number
  private readonly livenessTimeoutMs: number
  private readonly userCamsStoreFile: string
  private cams: LiveCamDefinition[]
  private userStore: UserCamsStoreFile
  private readonly cache = new Map<string, CacheEntry>()
  private readonly pendingResolutions = new Map<
    string,
    Promise<CamSelection | null>
  >()
  private recentIds: string[] = []

  private constructor(options: LiveCamServiceOptions) {
    this.livenessTtlMs = options.livenessTtlMs
    this.livenessTimeoutMs = options.livenessTimeoutMs
    this.userCamsStoreFile = options.userCamsStoreFile
    this.userStore = this.loadUserStore()
    this.cams = this.buildCams()
  }

  public static async create(
    options: LiveCamServiceOptions,
  ): Promise<LiveCamService> {
    const service = new LiveCamService(options)
    if (service.userStore.version === 1) {
      service.userStore.added = service.userStore.added.filter(
        (cam) => !isCatCam(cam),
      )
      service.userStore.version = 2
      await service.saveUserStore()
      service.cams = service.buildCams()
    }
    return service
  }

  // Pick a random cam that is currently live, skipping the excluded id and (when
  // possible) recently shown cams. Returns null when nothing is live.
  public async pickNext(
    options: { excludeId?: string | null } = {},
  ): Promise<CamSelection | null> {
    const excludeId = options.excludeId ?? null
    const pool = this.cams.filter((cam) => cam.id !== excludeId)
    const candidates = pool.length > 0 ? pool : this.cams
    const ordered = this.orderByFreshness(this.shuffle(candidates))

    const firstCandidates = ordered.slice(
      0,
      MAX_RANDOM_RESOLUTION_ATTEMPTS,
    )
    const attemptedIds = new Set<string>()
    for (const cam of firstCandidates) {
      attemptedIds.add(cam.id)
      const selection = await this.resolve(cam)
      if (selection) {
        this.markRecent(cam.id)
        return selection
      }
    }

    // Use a fixed YouTube broadcast as the final fallback. `compute` checks
    // that it is currently live before returning it.
    const fallback = ordered.find(
      (cam) => cam.kind === 'youtube-video' && !attemptedIds.has(cam.id),
    )
    if (fallback) {
      const selection = await this.resolve(fallback)
      if (selection) {
        this.markRecent(fallback.id)
        return selection
      }
    }

    return null
  }

  // Resolve and return one specific cam id (used for temporary testing pins).
  public async pickById(camId: string): Promise<CamSelection | null> {
    const cam = this.cams.find((entry) => entry.id === camId)
    if (!cam) {
      return null
    }

    const selection = await this.resolve(cam)
    if (selection) {
      this.markRecent(cam.id)
    }
    return selection
  }

  // Return every cam currently in the rotation (built-in minus removed, plus
  // user-added entries). Used by the admin management interface.
  public getCams(): LiveCamDefinition[] {
    return [...this.cams]
  }

  // Add a cam from a user-supplied URL. YouTube watch/shorts/channel links are
  // parsed into their kind-specific definition; any other URL is treated as a
  // direct HLS stream. The URL is verified to be currently live/streamable
  // before being accepted; a failure returns an error instead of adding.
  // Persisted to disk so additions survive restarts.
  public async addCam(
    rawUrl: string,
    options: AddCamOptions = {},
  ): Promise<AddCamResult> {
    const cam = this.parseUserUrl(rawUrl, options)
    if (!cam) {
      return {
        ok: false,
        error: 'The provided URL could not be parsed as a cam.',
      }
    }

    const existing = this.cams.find((entry) => entry.id === cam.id)
    if (existing) {
      return { ok: true, cam: existing }
    }

    const validation = await this.validateCam(cam)
    if (!validation.ok) {
      return { ok: false, error: validation.error }
    }

    if (validation.title && (!options.title || options.title.trim() === '')) {
      cam.title = validation.title
    }

    this.userStore.added.push(cam)
    this.cams = [...this.cams, cam]
    await this.saveUserStore()
    return { ok: true, cam }
  }

  // Permanently remove a cam by id. User-added cams are deleted from the store;
  // built-in cams are added to a persisted removal list so they stay out of the
  // rotation across restarts.
  public async removeCam(camId: string): Promise<boolean> {
    const addedIndex = this.userStore.added.findIndex((cam) => cam.id === camId)
    if (addedIndex >= 0) {
      this.userStore.added.splice(addedIndex, 1)
      this.cams = this.cams.filter((cam) => cam.id !== camId)
      await this.saveUserStore()
      return true
    }

    if (
      LIVE_CAMS.some((cam) => cam.id === camId) &&
      !this.userStore.removedIds.includes(camId)
    ) {
      this.userStore.removedIds.push(camId)
      this.cams = this.cams.filter((cam) => cam.id !== camId)
      await this.saveUserStore()
      return true
    }

    return false
  }

  // Verify a prospective user-added cam is actually live and playable before it
  // is accepted. Returns an error message when it is not.
  private async validateCam(
    cam: UserAddableCam,
  ): Promise<
    | { ok: true; title?: string }
    | { ok: false; error: string }
  > {
    switch (cam.kind) {
      case 'youtube-video': {
        const live = await this.fetchYouTubeLivePage(
          `https://www.youtube.com/watch?v=${cam.videoId}`,
        )
        if (!live) {
          return {
            ok: false,
            error:
              'This YouTube video is not currently live or cannot be embedded.',
          }
        }
        return { ok: true, title: live.title || undefined }
      }
      case 'youtube-channel': {
        const live = await this.fetchYouTubeChannelLive(cam.handle)
        if (!live) {
          return {
            ok: false,
            error:
              'This YouTube channel has no current live broadcast that can be embedded.',
          }
        }
        return { ok: true, title: live.title || undefined }
      }
      case 'hls': {
        const ok = await this.checkManifest(cam.hlsUrl)
        if (!ok) {
          return {
            ok: false,
            error:
              'This URL did not return a streamable HLS playlist (#EXTM3U).',
          }
        }
        return { ok: true }
      }
      default: {
        const exhaustive: never = cam
        return exhaustive
      }
    }
  }

  // Resolve a cam to a playable selection, caching hits and misses for a short
  // window so rapid scene cycles don't re-probe every source.
  private async resolve(cam: LiveCamDefinition): Promise<CamSelection | null> {
    const cached = this.cache.get(cam.id)
    if (cached && Date.now() - cached.resolvedAt < this.livenessTtlMs) {
      return cached.selection
    }

    const pending = this.pendingResolutions.get(cam.id)
    if (pending) {
      return pending
    }

    const resolution = this.compute(cam)
    this.pendingResolutions.set(cam.id, resolution)
    try {
      const selection = await resolution
      this.cache.set(cam.id, { selection, resolvedAt: Date.now() })
      return selection
    } finally {
      if (this.pendingResolutions.get(cam.id) === resolution) {
        this.pendingResolutions.delete(cam.id)
      }
    }
  }

  private async compute(cam: LiveCamDefinition): Promise<CamSelection | null> {
    switch (cam.kind) {
      case 'youtube-channel': {
        const live = await this.fetchYouTubeChannelLive(cam.handle)
        if (!live) {
          return null
        }
        return {
          id: cam.id,
          title: live.title || cam.title,
          location: cam.location,
          kind: 'youtube',
          youtubeId: live.videoId,
        }
      }
      case 'youtube-video': {
        const live = await this.fetchYouTubeLivePage(
          `https://www.youtube.com/watch?v=${cam.videoId}`,
        )
        if (!live) {
          return null
        }
        return {
          id: cam.id,
          title: live.title || cam.title,
          location: cam.location,
          kind: 'youtube',
          youtubeId: live.videoId,
        }
      }
      case 'hls':
      case 'fish-doorbell': {
        const hlsUrl = cam.kind === 'hls'
          ? cam.hlsUrl
          : await this.fetchFishDoorbellManifest(cam.pageUrl)
        if (!hlsUrl || !(await this.checkManifest(hlsUrl))) {
          return null
        }
        return {
          id: cam.id,
          title: cam.title,
          location: cam.location,
          kind: 'hls',
          hlsUrl,
        }
      }
      case 'snapshot':
        return (await this.checkSnapshot(cam.imageUrl)) ? cam : null
      case 'verkada': {
        const manifestUrl = await this.fetchVerkadaManifest(cam.authUrl)
        if (!manifestUrl) {
          return null
        }
        const ok = await this.checkManifest(manifestUrl)
        if (!ok) {
          return null
        }
        return {
          id: cam.id,
          title: cam.title,
          location: cam.location,
          kind: 'hls',
          hlsUrl: `/api/cams/proxy/master.m3u8?src=${encodeURIComponent(manifestUrl)}`,
        }
      }
      default: {
        const exhaustive: never = cam
        return exhaustive
      }
    }
  }

  private async fetchYouTubeChannelLive(
    handle: string,
  ): Promise<{ videoId: string; title: string } | null> {
    return this.fetchYouTubeLivePage(
      `https://www.youtube.com/@${handle}/live?hl=en&gl=US`,
    )
  }

  private async fetchYouTubeLivePage(
    url: string,
  ): Promise<{ videoId: string; title: string } | null> {
    const html = await this.fetchText(
      url,
      {
        'user-agent': RESOLVE_UA,
        'accept-language': 'en-US,en;q=0.9',
        cookie: 'CONSENT=YES+1; SOCS=CAI',
      },
    )
    if (
      !html ||
      !html.includes('"isLiveNow":true') ||
      !html.includes('"playableInEmbed":true')
    ) {
      return null
    }

    const idMatch = html.match(
      /<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})">/,
    )
    if (!idMatch) {
      return null
    }

    const titleMatch = html.match(/<meta property="og:title" content="([^"]*)"/)
    return { videoId: idMatch[1], title: cleanTitle(titleMatch?.[1] ?? '') }
  }

  private async checkManifest(url: string): Promise<boolean> {
    const body = await this.fetchText(url, {})
    return body !== null && body.includes('#EXTM3U')
  }

  private async fetchFishDoorbellManifest(pageUrl: string): Promise<string | null> {
    const html = await this.fetchText(pageUrl, {})
    if (!html) {
      return null
    }

    // The off-season page has highlights but omits the live player.
    const source = load(html)('video.js-stream[data-src]').attr('data-src')
    if (!source) {
      return null
    }

    try {
      const url = new URL(source)
      return url.origin === `https://${FISH_DOORBELL_HLS_HOST}` &&
        url.pathname.endsWith('.m3u8') && !url.username && !url.password
        ? url.href
        : null
    } catch {
      return null
    }
  }

  private async checkSnapshot(url: string): Promise<boolean> {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(this.livenessTimeoutMs),
      })
      if (!response.ok) {
        await response.body?.cancel()
        return false
      }
      // Jigokudani serves JPEGs with a text/plain content type.
      const image = new Uint8Array(await response.arrayBuffer())
      return image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff
    } catch {
      return false
    }
  }

  // Resolve a Verkada embed-auth URL into the underlying short-lived HLS
  // manifest URL. We extract it from the redirect hash payload.
  private async fetchVerkadaManifest(authUrl: string): Promise<string | null> {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      controller.abort()
    }, this.livenessTimeoutMs)
    timer.unref()

    try {
      const response = await fetch(authUrl, {
        signal: controller.signal,
        redirect: 'manual',
        headers: { 'user-agent': RESOLVE_UA },
      })
      if (response.status < 300 || response.status >= 400) {
        return null
      }

      const location = response.headers.get('location')
      if (!location) {
        return null
      }

      const parsed = new URL(location)
      const hashPayload = parsed.hash.startsWith('#')
        ? parsed.hash.slice(1)
        : parsed.hash
      if (!hashPayload) {
        return null
      }

      const payload = JSON.parse(
        decodeURIComponent(hashPayload),
      ) as {
        urlHD?: string
        urlSD?: string
      }
      const manifestUrl = payload.urlHD ?? payload.urlSD
      if (!manifestUrl) {
        return null
      }

      let manifestParsed: URL
      try {
        manifestParsed = new URL(manifestUrl)
      } catch {
        return null
      }
      if (
        manifestParsed.hostname !== VERKADA_HLS_HOST ||
        (manifestParsed.protocol !== 'https:' &&
          manifestParsed.protocol !== 'http:')
      ) {
        return null
      }

      return manifestParsed.toString()
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  private async fetchText(
    url: string,
    headers: Record<string, string>,
  ): Promise<string | null> {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      controller.abort()
    }, this.livenessTimeoutMs)
    timer.unref()

    try {
      const response = await fetch(url, { signal: controller.signal, headers })
      if (!response.ok) {
        return null
      }
      return await response.text()
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  private buildCams(): LiveCamDefinition[] {
    const removedIds = new Set(this.userStore.removedIds)
    return [
      ...LIVE_CAMS.filter((cam) => !removedIds.has(cam.id)),
      ...this.userStore.added,
    ]
  }

  private loadUserStore(): UserCamsStoreFile {
    const emptyStore: UserCamsStoreFile = { version: 2, added: [], removedIds: [] }
    if (!this.userCamsStoreFile) {
      return emptyStore
    }

    try {
      const raw = readFileSync(this.userCamsStoreFile, 'utf8')
      const parsed = JSON.parse(raw) as Partial<UserCamsStoreFile>
      return {
        version: parsed.version === 2 ? 2 : 1,
        added: Array.isArray(parsed.added)
          ? this.sanitizeCams(parsed.added)
          : [],
        removedIds: Array.isArray(parsed.removedIds)
          ? parsed.removedIds.filter(
              (id): id is string => typeof id === 'string' && id.length > 0,
            )
          : [],
      }
    } catch (error) {
      const errorCode = (error as NodeJS.ErrnoException).code
      if (errorCode !== 'ENOENT') {
        console.error('[cams] failed to load user cam store', error)
      }
      return emptyStore
    }
  }

  private async saveUserStore(): Promise<void> {
    if (!this.userCamsStoreFile) {
      return
    }

    await fs.mkdir(path.dirname(this.userCamsStoreFile), { recursive: true })
    const json = JSON.stringify(this.userStore, null, 2)
    const tempFilePath = `${this.userCamsStoreFile}${USER_CAMS_WRITE_TEMP_SUFFIX}`
    await fs.writeFile(tempFilePath, json, 'utf8')
    await fs.rename(tempFilePath, this.userCamsStoreFile)
  }

  private sanitizeCams(entries: unknown): LiveCamDefinition[] {
    if (!Array.isArray(entries)) {
      return []
    }

    const result: LiveCamDefinition[] = []
    for (const entry of entries) {
      if (typeof entry !== 'object' || entry === null) {
        continue
      }
      const candidate = entry as LiveCamDefinition
      if (
        typeof candidate.id !== 'string' ||
        typeof candidate.title !== 'string' ||
        typeof candidate.location !== 'string'
      ) {
        continue
      }

      if (candidate.kind === 'youtube-video' && typeof candidate.videoId === 'string') {
        result.push({
          id: candidate.id,
          kind: 'youtube-video',
          videoId: candidate.videoId,
          title: candidate.title,
          location: candidate.location,
        })
      } else if (
        candidate.kind === 'youtube-channel' &&
        typeof candidate.handle === 'string'
      ) {
        result.push({
          id: candidate.id,
          kind: 'youtube-channel',
          handle: candidate.handle,
          title: candidate.title,
          location: candidate.location,
        })
      } else if (candidate.kind === 'hls' && typeof candidate.hlsUrl === 'string') {
        result.push({
          id: candidate.id,
          kind: 'hls',
          hlsUrl: candidate.hlsUrl,
          title: candidate.title,
          location: candidate.location,
        })
      } else if (
        candidate.kind === 'verkada' &&
        typeof candidate.authUrl === 'string'
      ) {
        result.push({
          id: candidate.id,
          kind: 'verkada',
          authUrl: candidate.authUrl,
          title: candidate.title,
          location: candidate.location,
        })
      }
    }
    return result
  }

  // Turn a user-supplied URL into a cam definition. YouTube watch/shorts links
  // become youtube-video entries, @handle links become youtube-channel entries,
  // and everything else is treated as a direct HLS stream URL.
  private parseUserUrl(
    rawUrl: string,
    options: AddCamOptions,
  ): UserAddableCam | null {
    let parsed: URL
    try {
      parsed = new URL(rawUrl)
    } catch {
      return null
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null
    }

    const host = parsed.hostname.replace(/^www\./, '')
    const title =
      options.title && options.title.trim().length > 0
        ? options.title.trim()
        : undefined
    const location =
      options.location && options.location.trim().length > 0
        ? options.location.trim()
        : undefined

    if (host === 'youtu.be') {
      const videoId = parsed.pathname.replace(/^\//, '')
      if (!this.isYoutubeVideoId(videoId)) {
        return null
      }
      return this.toVideoCam(videoId, title, location)
    }

    if (host === 'youtube.com') {
      const videoId = parsed.searchParams.get('v')
      if (videoId && this.isYoutubeVideoId(videoId)) {
        return this.toVideoCam(videoId, title, location)
      }

      const shortsMatch = parsed.pathname.match(/^\/shorts\/([\w-]{11})/)
      if (shortsMatch) {
        return this.toVideoCam(shortsMatch[1], title, location)
      }

      const handleMatch = parsed.pathname.match(/^\/@([^/]+)/)
      if (handleMatch) {
        const handle = handleMatch[1]
        return {
          id: this.toUserCamId(handle),
          kind: 'youtube-channel',
          handle,
          title: title ?? handle,
          location: location ?? 'YouTube channel',
        }
      }
      return null
    }

    return {
      id: this.toUserCamId(rawUrl),
      kind: 'hls',
      hlsUrl: rawUrl,
      title: title ?? host,
      location: location ?? host,
    }
  }

  private toVideoCam(
    videoId: string,
    title?: string,
    location?: string,
  ): UserAddableCam {
    return {
      id: this.toUserCamId(videoId),
      kind: 'youtube-video',
      videoId,
      title: title ?? 'YouTube Live',
      location: location ?? 'YouTube',
    }
  }

  private isYoutubeVideoId(value: string): boolean {
    return /^[\w-]{11}$/.test(value)
  }

  // Deterministic id for a user-added cam, so re-adding the same URL is a no-op.
  private toUserCamId(value: string): string {
    let hash = 0x811c9dc5
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index)
      hash = Math.imul(hash, 0x01000193)
    }
    return `${USER_CAM_ID_PREFIX}${(hash >>> 0).toString(36)}`
  }

  private orderByFreshness(cams: LiveCamDefinition[]): LiveCamDefinition[] {
    const fresh = cams.filter((cam) => !this.recentIds.includes(cam.id))
    const recent = cams.filter((cam) => this.recentIds.includes(cam.id))
    return [...fresh, ...recent]
  }

  private markRecent(camId: string): void {
    const limit = Math.min(MAX_RECENT, Math.max(1, this.cams.length - 1))
    this.recentIds = [
      camId,
      ...this.recentIds.filter((id) => id !== camId),
    ].slice(0, limit)
  }

  private shuffle<T>(items: T[]): T[] {
    const copy = [...items]
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(Math.random() * (index + 1))
      const temp = copy[index]
      copy[index] = copy[swapIndex]
      copy[swapIndex] = temp
    }
    return copy
  }
}
