import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { Type } from 'typebox'

const WORK_ROOT = '/work'
const AGENTS_PATH = '/work/AGENTS.md'
const TOOLS_PATH = '/work/.runtime/tools.json'
const KNOWLEDGE_DB_PATH = '/knowledge/db.sqlite'
const SQL_MAX_ROWS = 200
const SQL_MAX_BYTES = 64 * 1024
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g

const BASH_GUIDELINES = [
  '/work is the writable conversation workspace for scripts and intermediate files; /tmp is for disposable intermediate files.',
  'Use `document-extract FILE` to extract PDF, DOCX, PPTX, XLSX, XLS, XLSM, or XLSB content (scanned PDFs use French and English OCR automatically).',
  'Use `python` (standard library), `node`, `jq`, `rg`, `fd`, and `file` for local data transformations and file inspection.',
  'Do not install apt, npm, or pip packages at runtime; use only the tools already installed.',
  'Prefer direct `sql` queries and small scripts over manually reading large files.'
]

function skipLeadingWhitespaceAndComments(sql, startIndex) {
  let i = startIndex
  const len = sql.length
  while (i < len) {
    const ch = sql[i]
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
      i += 1
      continue
    }
    if (ch === '-' && sql[i + 1] === '-') {
      i += 2
      while (i < len && sql[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2)
      if (end === -1) return -1
      i = end + 2
      continue
    }
    break
  }
  return i
}

/**
 * Validates that `raw` is a single read-only SQLite `SELECT` or `WITH` statement.
 * Strips leading comments, rejects multi-statement semicolons outside string/identifier literals,
 * and allows a single optional trailing semicolon.
 */
export function validateReadOnlySql(raw) {
  if (typeof raw !== 'string') {
    throw new Error('SQL query must be a string.')
  }
  const start = skipLeadingWhitespaceAndComments(raw, 0)
  if (start === -1) {
    throw new Error('Unterminated SQL block comment.')
  }
  if (start >= raw.length) {
    throw new Error('SQL query is empty.')
  }
  if (!/^(?:SELECT|WITH)(?![A-Za-z0-9_$])/i.test(raw.slice(start))) {
    throw new Error('Only read-only SELECT or WITH queries are allowed.')
  }

  let i = start
  const len = raw.length
  while (i < len) {
    const ch = raw[i]
    if (ch === "'") {
      i += 1
      while (i < len) {
        if (raw[i] === "'") {
          if (raw[i + 1] === "'") {
            i += 2
            continue
          }
          i += 1
          break
        }
        i += 1
      }
      continue
    }
    if (ch === '"') {
      i += 1
      while (i < len) {
        if (raw[i] === '"') {
          if (raw[i + 1] === '"') {
            i += 2
            continue
          }
          i += 1
          break
        }
        i += 1
      }
      continue
    }
    if (ch === '`') {
      i += 1
      while (i < len) {
        if (raw[i] === '`') {
          if (raw[i + 1] === '`') {
            i += 2
            continue
          }
          i += 1
          break
        }
        i += 1
      }
      continue
    }
    if (ch === '[') {
      const end = raw.indexOf(']', i + 1)
      i = end === -1 ? len : end + 1
      continue
    }
    if (ch === '-' && raw[i + 1] === '-') {
      i += 2
      while (i < len && raw[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && raw[i + 1] === '*') {
      const end = raw.indexOf('*/', i + 2)
      if (end === -1) throw new Error('Unterminated SQL block comment.')
      i = end + 2
      continue
    }
    if (ch === ';') {
      const after = skipLeadingWhitespaceAndComments(raw, i + 1)
      if (after === -1) throw new Error('Unterminated SQL block comment.')
      if (after < len) {
        throw new Error('Multiple SQL statements are not allowed.')
      }
      return raw.slice(start, i).trim()
    }
    i += 1
  }

  return raw.slice(start).trim()
}

function normalizeSqlCell(value) {
  if (typeof value === 'bigint') {
    const asNumber = Number(value)
    return Number.isSafeInteger(asNumber) ? asNumber : value.toString()
  }
  if (value instanceof Uint8Array) {
    return `<blob:${value.byteLength} bytes>`
  }
  return value
}

function normalizeSqlRow(row) {
  const normalized = {}
  for (const [key, value] of Object.entries(row)) {
    normalized[key] = normalizeSqlCell(value)
  }
  return normalized
}

export function formatSqlError(error, query) {
  const message = error instanceof Error ? error.message : String(error)
  const isFtsError =
    /fts5/i.test(message) ||
    (/\bmatch\b/i.test(query) && /syntax error|no such column|unterminated string/i.test(message))
  if (isFtsError) {
    return `${message} — Astuce FTS5 : entourez les termes contenant un tiret ou une apostrophe de guillemets doubles dans MATCH (ex. MATCH '"sous-location"' ou MATCH '"l''eau"').`
  }
  return message
}

function normalizeReadInput(rawPath) {
  let normalized = rawPath.replace(UNICODE_SPACES, ' ')
  if (normalized.startsWith('@')) normalized = normalized.slice(1)
  if (normalized === '~') return homedir()
  if (normalized.startsWith('~/')) return join(homedir(), normalized.slice(2))
  if (/^file:\/\//i.test(normalized)) {
    try {
      return fileURLToPath(normalized)
    } catch {
      return null
    }
  }
  return normalized
}

function canonicalizeWithMissingTail(targetPath) {
  try {
    return { ok: true, path: realpathSync(targetPath) }
  } catch (error) {
    if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') {
      return { ok: false, reason: 'Access denied: path could not be resolved.' }
    }
  }

  try {
    if (lstatSync(targetPath).isSymbolicLink()) {
      return { ok: false, reason: 'Access denied: symbolic link target does not exist.' }
    }
  } catch {
    // Entry itself does not exist; walk up to nearest existing ancestor.
  }

  const tail = []
  let current = targetPath
  while (true) {
    const parent = dirname(current)
    tail.unshift(basename(current))
    if (parent === current) {
      return { ok: false, reason: 'Access denied: path could not be resolved.' }
    }
    try {
      const realParent = realpathSync(parent)
      return { ok: true, path: join(realParent, ...tail) }
    } catch (error) {
      if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') {
        return { ok: false, reason: 'Access denied: path could not be resolved.' }
      }
      try {
        if (lstatSync(parent).isSymbolicLink()) {
          return { ok: false, reason: 'Access denied: symbolic link target does not exist.' }
        }
      } catch {
        // Continue walking up.
      }
      current = parent
    }
  }
}

function assertConfinedRelativePath(rel) {
  if (!rel || rel === '.' || rel === '..' || rel.startsWith('../') || isAbsolute(rel)) {
    return { ok: false, reason: 'Access denied: path is outside /work.' }
  }
  const segments = rel.split('/').filter(Boolean)
  if (segments.length === 0) {
    return { ok: false, reason: 'Access denied: path is outside /work.' }
  }
  if (segments.some((segment) => segment.startsWith('.'))) {
    return { ok: false, reason: 'Access denied: hidden paths under /work are not readable.' }
  }
  if (segments.length === 1 && segments[0].toLowerCase() === 'agents.md') {
    return { ok: false, reason: 'Access denied: /work/AGENTS.md is not readable.' }
  }
  return { ok: true }
}

/**
 * Confinement check for `read` when `bash` is disabled: strictly inside `workRoot`,
 * blocking hidden files/directories (`.*`), symlinks escaping or targeting blocked files,
 * and `AGENTS.md` (case-insensitive to guard macOS virtiofs mounts).
 */
export function resolveConfinedReadPath(rawPath, workRoot = WORK_ROOT) {
  if (typeof rawPath !== 'string' || !rawPath.trim() || rawPath.includes('\0')) {
    return { ok: false, reason: 'Access denied: invalid file path.' }
  }
  const expanded = normalizeReadInput(rawPath)
  if (expanded === null || expanded.includes('\0')) {
    return { ok: false, reason: 'Access denied: invalid file path.' }
  }

  const resolvedWorkRoot = resolve(workRoot)
  let canonicalWorkRoot = resolvedWorkRoot
  try {
    canonicalWorkRoot = realpathSync(resolvedWorkRoot)
  } catch {
    // Use resolvedWorkRoot when workRoot does not exist yet.
  }

  const resolvedTarget = isAbsolute(expanded)
    ? resolve(expanded)
    : resolve(resolvedWorkRoot, expanded)

  const lexicalCheck = assertConfinedRelativePath(relative(resolvedWorkRoot, resolvedTarget))
  if (!lexicalCheck.ok) return lexicalCheck

  const canonical = canonicalizeWithMissingTail(resolvedTarget)
  if (!canonical.ok) return canonical

  const canonicalCheck = assertConfinedRelativePath(relative(canonicalWorkRoot, canonical.path))
  if (!canonicalCheck.ok) return canonicalCheck

  return { ok: true, canonicalPath: canonical.path }
}

function fileStatKey(filePath) {
  try {
    const stat = statSync(filePath)
    return `${stat.ino}:${stat.mtimeMs}:${stat.size}`
  } catch {
    return null
  }
}

export default function hotRuntimeExtension(pi) {
  const llmBaseUrl = process.env.PIERRE_LLM_BASE_URL
  const llmProvider = process.env.PIERRE_LLM_PROVIDER
  if (llmBaseUrl && llmProvider === 'openai-compatible' && process.env.PIERRE_LLM_MODEL) {
    const id = process.env.PIERRE_LLM_MODEL
    pi.registerProvider('openai-compatible', {
      baseUrl: llmBaseUrl,
      apiKey: process.env.PIERRE_LLM_API_KEY ? '$PIERRE_LLM_API_KEY' : 'local',
      api: 'openai-completions',
      models: [
        {
          id,
          name: id,
          reasoning: false,
          input: ['text', 'image'],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 128_000,
          maxTokens: 16_384,
          compat: {
            supportsStore: false,
            supportsDeveloperRole: false,
            supportsReasoningEffort: false,
            supportsUsageInStreaming: true,
            supportsStrictMode: false,
            supportsLongCacheRetention: false,
            maxTokensField: 'max_tokens'
          }
        }
      ]
    })
  } else if (llmBaseUrl && (llmProvider === 'anthropic' || llmProvider === 'openai')) {
    pi.registerProvider(llmProvider, { baseUrl: llmBaseUrl })
  }

  const warmUrl = process.env.PIERRE_WARM_URL
  if (warmUrl) {
    fetch(warmUrl, { method: 'HEAD', signal: AbortSignal.timeout(5_000) }).catch(() => {})
  }

  let knowledgeDb = null

  function getKnowledgeDb() {
    if (knowledgeDb !== null) return knowledgeDb
    const db = new DatabaseSync(KNOWLEDGE_DB_PATH, { readOnly: true, defensive: true })
    db.exec('PRAGMA query_only = ON')
    knowledgeDb = db
    return knowledgeDb
  }

  pi.registerTool({
    name: 'sql',
    label: 'SQL',
    description:
      'Execute a single read-only SQLite SELECT or WITH query against /knowledge/db.sqlite (tables and FTS5 documents). Returns JSON { rows, truncated } capped at 200 rows and 64 KiB.',
    promptSnippet: 'Query /knowledge/db.sqlite with a read-only SQL SELECT or WITH statement',
    promptGuidelines: [
      'Use `sql` to query `/knowledge/db.sqlite` (read-only SELECT or WITH queries, including FTS5 `documents MATCH ...`). Never use `sqlite3` via bash.',
      'In FTS5 MATCH queries with French hyphens or apostrophes, wrap the term in double quotes inside MATCH (e.g. `MATCH \'"sous-location"\'` or `MATCH \'"l\'\'eau"\'`).'
    ],
    defaultActive: false,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    },
    parameters: Type.Object(
      {
        query: Type.String({
          minLength: 1,
          description: 'Single read-only SQL SELECT or WITH query against /knowledge/db.sqlite.'
        })
      },
      { additionalProperties: false }
    ),
    async execute(_toolCallId, params) {
      const cleaned = validateReadOnlySql(params.query)
      try {
        const db = getKnowledgeDb()
        const stmt = db.prepare(cleaned)
        const rows = []
        let truncated = false
        let payloadBytes = 32

        for (const rawRow of stmt.iterate()) {
          if (rows.length >= SQL_MAX_ROWS) {
            truncated = true
            break
          }
          const row = normalizeSqlRow(rawRow)
          const rowBytes =
            Buffer.byteLength(JSON.stringify(row), 'utf8') + (rows.length > 0 ? 1 : 0)
          if (payloadBytes + rowBytes > SQL_MAX_BYTES) {
            truncated = true
            break
          }
          rows.push(row)
          payloadBytes += rowBytes
        }

        const result = { rows, truncated }
        return {
          content: [{ type: 'text', text: JSON.stringify(result) }],
          details: { rowCount: rows.length, truncated }
        }
      } catch (error) {
        throw new Error(formatSqlError(error, cleaned))
      }
    }
  })

  let agentsStatKey = null
  let cachedAgents = null
  let toolsStatKey = null
  let loadedTools = null
  let initialSkills = null

  function refreshRuntimeTools() {
    const key = fileStatKey(TOOLS_PATH)
    if (key === null) {
      toolsStatKey = null
      loadedTools = null
      return
    }
    if (key === toolsStatKey && loadedTools !== null) return
    try {
      const parsed = JSON.parse(readFileSync(TOOLS_PATH, 'utf8'))
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !Array.isArray(parsed.tools) ||
        !Array.isArray(parsed.skills) ||
        !parsed.tools.every((item) => typeof item === 'string') ||
        !parsed.skills.every((item) => typeof item === 'string')
      ) {
        toolsStatKey = key
        loadedTools = null
        return
      }
      const tools = [...new Set(parsed.tools)]
      const skills = [...new Set(parsed.skills)]
      toolsStatKey = key
      loadedTools = {
        tools,
        skills,
        toolSet: new Set(tools),
        skillSet: new Set(skills)
      }
    } catch {
      toolsStatKey = key
      loadedTools = null
    }
  }

  function refreshAgentsFile() {
    const key = fileStatKey(AGENTS_PATH)
    if (key === null) {
      agentsStatKey = null
      cachedAgents = null
      return
    }
    if (key === agentsStatKey && cachedAgents !== null) return
    try {
      cachedAgents = readFileSync(AGENTS_PATH, 'utf8').replace(/^\uFEFF/, '')
      agentsStatKey = key
    } catch {
      agentsStatKey = null
      cachedAgents = null
    }
  }

  pi.on('before_agent_start', (event) => {
    refreshRuntimeTools()
    refreshAgentsFile()

    const activeTools = loadedTools ? loadedTools.tools : []
    const activeToolSet = loadedTools ? loadedTools.toolSet : null
    const allowedSkillSet = loadedTools ? loadedTools.skillSet : null

    pi.setActiveTools(activeTools)

    const options = event.systemPromptOptions
    if (!options) return

    if (Array.isArray(options.skills)) {
      if (initialSkills === null) {
        initialSkills = options.skills.slice()
      }
      options.skills = allowedSkillSet
        ? initialSkills.filter((skill) => skill && allowedSkillSet.has(skill.name))
        : []
    }

    if (Array.isArray(options.contextFiles)) {
      options.contextFiles = options.contextFiles.filter((file) => file?.path !== AGENTS_PATH)
      if (cachedAgents !== null) {
        options.contextFiles.push({ path: AGENTS_PATH, content: cachedAgents })
      }
    }

    if (options.toolGuidelines && typeof options.toolGuidelines === 'object') {
      if (activeToolSet?.has('bash')) {
        const existing = Array.isArray(options.toolGuidelines.bash)
          ? options.toolGuidelines.bash
          : []
        options.toolGuidelines.bash = [...existing, ...BASH_GUIDELINES]
      } else {
        delete options.toolGuidelines.bash
      }
    }
  })

  pi.on('tool_call', (event) => {
    if (!loadedTools || !loadedTools.toolSet.has(event.toolName)) {
      return {
        block: true,
        reason: `Tool "${event.toolName}" is not enabled for this session.`
      }
    }

    if (!loadedTools.toolSet.has('bash') && event.toolName === 'read') {
      const checked = resolveConfinedReadPath(event.input?.path, WORK_ROOT)
      if (!checked.ok) {
        return { block: true, reason: checked.reason }
      }
      if (event.input && typeof event.input === 'object') {
        event.input.path = checked.canonicalPath
      }
    }
  })
}
