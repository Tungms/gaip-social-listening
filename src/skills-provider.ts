import { readFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type { SkillCandidate } from '@deepseek-ai/dsh-skill'

export const BUNDLED_SKILL_NAMES = [
  'social-crisis-triage',
  'daily-leadership-brief',
] as const

const PROVIDER_NAME = 'gaip-social-listening'
const BUNDLED_SKILL_RANK = 600

function stripMatchingQuotes(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
    (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
  ) {
    return value.slice(1, -1)
  }
  return value
}

function parseYamlFrontmatter(frontmatter: string): { name?: string; description: string } {
  const lines = frontmatter.split(/\r?\n/)
  let name: string | undefined
  let description = ''

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''

    const nameMatch = /^name:\s*(.+)$/.exec(line)
    if (nameMatch?.[1]) {
      const parsedName = stripMatchingQuotes(nameMatch[1].trim()).trim()
      if (parsedName) {
        name = parsedName
      }
      continue
    }

    const descMatch = /^description:\s*(.*)$/.exec(line)
    if (!descMatch) continue

    const rest = (descMatch[1] ?? '').trim()
    const blockMatch = /^([>|])([+-])?\d*$/.exec(rest)

    if (blockMatch) {
      const style = blockMatch[1]
      const blockLines: string[] = []
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1] ?? ''
        if (nextLine.trim() === '' || /^[ \t]+/.test(nextLine)) {
          blockLines.push(nextLine)
          i += 1
        } else {
          break
        }
      }

      const nonEmptyIndents = blockLines
        .filter((l) => l.trim().length > 0)
        .map((l) => (/^[ \t]*/.exec(l)?.[0].length ?? 0))
      const minIndent = nonEmptyIndents.length > 0 ? Math.min(...nonEmptyIndents) : 0
      const dedented = blockLines.map((l) => (l.trim() === '' ? '' : l.slice(minIndent)))

      if (style === '|') {
        description = dedented.join('\n').trim()
      } else {
        // Folded block scalar ('>'): join adjacent non-empty lines with spaces, preserve blank lines as paragraphs.
        const paragraphs: string[] = []
        let current: string[] = []
        for (const l of dedented) {
          if (l === '') {
            if (current.length > 0) {
              paragraphs.push(current.join(' '))
              current = []
            }
          } else {
            current.push(l.trim())
          }
        }
        if (current.length > 0) {
          paragraphs.push(current.join(' '))
        }
        description = paragraphs.join('\n\n').trim()
      }
      continue
    }

    // Single-line scalar or plain multiline continuation.
    const parts: string[] = rest ? [rest] : []
    const isQuoted =
      (rest.startsWith('"') && rest.endsWith('"') && rest.length >= 2) ||
      (rest.startsWith("'") && rest.endsWith("'") && rest.length >= 2)
    if (!isQuoted) {
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1] ?? ''
        if (/^[ \t]+\S/.test(nextLine)) {
          parts.push(nextLine.trim())
          i += 1
        } else {
          break
        }
      }
    }
    description = stripMatchingQuotes(parts.join(' ').trim()).trim()
  }

  return { name, description }
}

function parseSkillMarkdown(raw: string, filePath: string): { name?: string; description: string; content: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw)
  if (!match?.[1]) {
    throw new Error(`${PROVIDER_NAME}: ${filePath} thiếu frontmatter YAML`)
  }
  const { name, description } = parseYamlFrontmatter(match[1])
  if (!description) {
    throw new Error(`${PROVIDER_NAME}: ${filePath} thiếu trường description`)
  }
  return {
    name,
    description,
    content: raw.slice(match[0].length).trim(),
  }
}

export function defaultSkillsRoot(): string {
  return fileURLToPath(new URL('../skills/', import.meta.url))
}

/**
 * Register the 2 bundled Marcom skills explicitly via `ctx.skills.registerProvider`
 * at `BUNDLED_SKILL_RANK` (600) so project/user skills can override them cleanly.
 */
export function registerListeningSkills(ctx: Context, skillsRoot: string = defaultSkillsRoot()): void {
  const skills = ctx.get('skills')
  if (!skills) return

  skills.registerProvider(control => ({
    name: PROVIDER_NAME,
    async list(options) {
      const candidates: SkillCandidate[] = []
      let complete = true

      for (const skillName of BUNDLED_SKILL_NAMES) {
        const dir = join(skillsRoot, skillName)
        const filePath = join(dir, 'SKILL.md')
        try {
          const raw = await readFile(filePath, { encoding: 'utf8', signal: options.signal })
          const parsed = parseSkillMarkdown(raw, filePath)
          candidates.push({
            name: parsed.name || skillName,
            description: parsed.description,
            invocation: { modelInvocable: true, userInvocable: true },
            provider: PROVIDER_NAME,
            source: 'bundled',
            rank: BUNDLED_SKILL_RANK,
            resourceBase: { kind: 'directory', path: dir.split(sep).join('/') },
            locator: filePath,
          })
        } catch (error) {
          if (options.signal?.aborted) throw error
          const code = error instanceof Error && 'code' in error ? (error as NodeJS.ErrnoException).code : undefined
          if (code !== 'ENOENT' && code !== 'ENOTDIR') {
            complete = false
          }
        }
      }

      return { candidates, complete }
    },
    async get(candidate, options) {
      const { rank: _rank, locator, ...summary } = candidate
      const filePath = typeof locator === 'string' ? locator : join(skillsRoot, candidate.name, 'SKILL.md')
      try {
        const raw = await readFile(filePath, { encoding: 'utf8', signal: options.signal })
        const parsed = parseSkillMarkdown(raw, filePath)
        return { ...summary, content: parsed.content }
      } catch (error) {
        if (options.signal?.aborted) throw error
        const code = error instanceof Error && 'code' in error ? (error as NodeJS.ErrnoException).code : undefined
        if (code === 'ENOENT' || code === 'ENOTDIR') {
          control.invalidate()
          return undefined
        }
        throw error
      }
    },
  }))
}
