import type { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { ListeningRuntime } from '../runtime.ts'
import { createDailyPressReportTool } from './daily-press-report.ts'
import { createEnrichArticleTool } from './enrich-article.ts'
import { createFetchMentionsTool } from './fetch-mentions.ts'
import { createGenerateActionTool } from './generate-action.ts'
import { createManageCaseTool } from './manage-case.ts'
import { createManageWatchlistTool } from './manage-watchlist.ts'
import { createQueryMentionsTool } from './query-mentions.ts'
import { createQuickBriefTool } from './quick-brief.ts'
import { createSaveAnalysisTool } from './save-analysis.ts'
import { createSendAlertTool } from './send-alert.ts'

export function createListeningTools(runtime: ListeningRuntime): ToolDefinition[] {
  return [
    createQuickBriefTool(runtime),
    createFetchMentionsTool(runtime),
    createEnrichArticleTool(runtime),
    createSaveAnalysisTool(runtime),
    createQueryMentionsTool(runtime),
    createDailyPressReportTool(runtime),
    createManageWatchlistTool(runtime),
    createSendAlertTool(runtime),
    createManageCaseTool(runtime),
    createGenerateActionTool(runtime),
  ]
}

export function registerListeningTools(ctx: Context, runtime: ListeningRuntime): void {
  for (const tool of createListeningTools(runtime)) {
    ctx.tools.register(tool)
  }
}
