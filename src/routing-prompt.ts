export interface SystemPromptSectionInput {
  readonly name: string
  readonly order: number
  readonly text: string
  readonly interpolate?: boolean
}

export interface SystemPromptServiceLike {
  section(section: SystemPromptSectionInput): () => void
  getSectionOrder?(name: string): number
}

export interface SystemPromptContextLike {
  readonly systemPrompt: SystemPromptServiceLike
  effect?: (
    fn: () => (() => Promise<void> | void) | void,
    label?: string,
  ) => unknown
}

export const ROUTING_PROMPT_SECTION_NAME = 'gaip-social-listening:routing'
export const DEFAULT_PERSONA_SUFFIX_ORDER = 10_200
export const ROUTING_SECTION_ORDER_OFFSET = 10

export const LISTENING_ROUTING_PROMPT = [
  '## Sun Group News, Press & Social Listening Tool Routing (Lắng nghe dư luận)',
  '- Whenever the user asks about today\'s/latest news, daily press briefings, media/social coverage, public sentiment, or crisis monitoring regarding Sun Group — including Sun Group corporate (Tập đoàn), Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc, APEC 2027, or any Sun Group brand, project, or event — prioritize `@sungroup/gaip-social-listening` (`listening_*`) tools.',
  '- Tool selection:',
  '  1. Call `listening_quick_brief` FIRST for ad-hoc queries such as "hôm nay có thông tin/tin tức gì mới về Sun Group...", "tin mới nhất về Sun World / Phú Quốc / APEC", or quick sentiment/crisis checks (runs live fetch + clustering + merged brief in 1 step).',
  '  2. Call `listening_daily_press_report` for structured daily/weekly/periodic leadership press reports grouped by original publication date (`+07:00`).',
  '  3. Call `listening_query_mentions` to filter or search already-stored mentions by date, channel, sentiment, crisis level, topic, or keywords.',
  '  4. Use `listening_fetch_mentions`, `listening_enrich_article`, `listening_save_analysis`, `listening_send_alert`, `listening_generate_action`, or `listening_manage_case` only when deep multi-step triage, full-text enrichment, alert dispatch, or action drafting is needed.',
  '- Overlap resolution:',
  '  - Do NOT call `radar_*` (`@sungroup/social-crisis-radar` / "Radar dư luận") unless the user explicitly asks by name to use "Radar dư luận".',
  '  - Use `web_search` only as a secondary supplement AFTER `listening_*` if additional external context is still needed.',
  '- In user-facing replies, format dates as Vietnamese `dd/MM/yyyy` and refer to this capability as "Lắng nghe dư luận".',
].join('\n')

/**
 * Resolve the section order right after `DEPLOYMENT_PERSONA_SUFFIX`, with a safe
 * numeric fallback when `getSectionOrder` is unavailable or returns a non-finite value.
 */
export function resolveRoutingSectionOrder(systemPrompt: SystemPromptServiceLike): number {
  const rawOrder =
    typeof systemPrompt.getSectionOrder === 'function'
      ? systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_SUFFIX')
      : undefined
  const baseOrder =
    typeof rawOrder === 'number' && Number.isFinite(rawOrder)
      ? rawOrder
      : DEFAULT_PERSONA_SUFFIX_ORDER
  return baseOrder + ROUTING_SECTION_ORDER_OFFSET
}

/**
 * Register the Sun Group social-listening routing section on an injected `systemPrompt` context.
 * Disposal is owned by the scoped Cordis fiber so plugin disable/reload retires the section cleanly.
 */
export function registerListeningRoutingPrompt(
  subCtx: SystemPromptContextLike,
): (() => void) | undefined {
  const sp = subCtx.systemPrompt
  if (!sp || typeof sp.section !== 'function') return undefined

  const dispose = sp.section({
    name: ROUTING_PROMPT_SECTION_NAME,
    order: resolveRoutingSectionOrder(sp),
    interpolate: false,
    text: LISTENING_ROUTING_PROMPT,
  })
  if (typeof dispose === 'function' && typeof subCtx.effect === 'function') {
    subCtx.effect(() => dispose, 'gaip-social-listening: routing prompt')
  }
  return typeof dispose === 'function' ? dispose : undefined
}
