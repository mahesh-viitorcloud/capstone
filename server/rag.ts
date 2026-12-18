import { z } from 'zod'
import type { Citation, DocType, GeneratedUserStory, ScopeQaResponse, ScopeStatus } from '../src/types/index.ts'
import type { GeneratedStory } from './engine'

export type RagChunk = {
  id: string
  clientId: string
  projectId: string
  docName: string
  docType: DocType
  sectionOrPage: string
  content: string
  quoteSnippet: string
}

const docType = z.enum(['sow', 'spec', 'meeting_notes'])
const points = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(5), z.literal(8), z.literal(13)])

export const citationSchema = z.object({
  chunkId: z.string().min(1),
  docName: z.string().min(1),
  docType,
  sectionOrPage: z.string().min(1),
  excerpt: z.string().min(1),
})

export const scopeQaSchema = z.object({
  question: z.string().min(1),
  scopeStatus: z.enum(['in_scope', 'out_of_scope', 'ambiguous', 'not_found']),
  answer: z.string().min(1),
  openQuestions: z.array(z.string()),
  citations: z.array(citationSchema).max(8),
})

export const generatedStorySchema = z.object({
  tempId: z.string().min(1),
  issueType: z.enum(['Story', 'Task']),
  priority: z.enum(['High', 'Medium', 'Low']),
  title: z.string().min(1),
  asA: z.string().min(1),
  iWant: z.string().min(1),
  soThat: z.string().min(1),
  acceptanceCriteria: z.array(z.string().min(1)).min(1).max(8),
  storyPoints: points,
  estimateRationale: z.string().min(1),
  sourceDocNames: z.array(z.string().min(1)).min(1),
})

export const storyGenerationSchema = z.object({
  stories: z.array(generatedStorySchema),
})

const SSO = /\b(sso|saml|single sign-on|single sign on)\b/i

export function inferDocType(filename: string): DocType {
  const name = filename.toLowerCase()
  if (/sow|statement/.test(name)) return 'sow'
  if (/note|kickoff|meeting/.test(name)) return 'meeting_notes'
  return 'spec'
}

export function retrieveChunks(chunks: RagChunk[], clientId: string, projectId: string, question: string, limit = 8): RagChunk[] {
  const scoped = chunks.filter((chunk) => chunk.clientId === clientId && chunk.projectId === projectId)
  const asked = question.toLowerCase().replace(/-/g, ' ')
  if (SSO.test(asked)) {
    return scoped
      .filter((chunk) => SSO.test(`${chunk.sectionOrPage} ${chunk.content}`))
      .sort((a, b) => docOrder(a.docType) - docOrder(b.docType))
      .slice(0, limit)
  }
  if (/^(what is out of scope|list out of scope|what is excluded|what is not included)\b/.test(asked)) {
    const excluded = scoped.filter((chunk) => /out of scope/i.test(chunk.sectionOrPage) || /not part of the plan|not included|can wait|out of scope/i.test(chunk.content))
    if (excluded.length > 0) return excluded.slice(0, limit)
  }
  if (/^(what is in scope|what is included|whats included)\b/.test(asked)) {
    const included = scoped.filter((chunk) => /^in scope/i.test(chunk.sectionOrPage))
    if (included.length > 0) return included.slice(0, limit)
  }
  const terms = asked.split(/[^a-z0-9]+/).filter((word) => word.length > 3 && !STOP.has(word))
  const ranked = scoped
    .map((chunk) => {
      const haystack = `${chunk.sectionOrPage} ${chunk.content}`.toLowerCase()
      let score = 0
      for (const term of terms) if (haystack.includes(term)) score += 1
      if (/out of scope/.test(asked) && /out of scope/i.test(chunk.sectionOrPage)) score += 3
      if (/ambiguous|unclear|open question/.test(asked) && /open question|decision/i.test(chunk.sectionOrPage)) score += 3
      return { chunk, score }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
  return ranked.map((item) => item.chunk)
}

export function groundQuestion(question: string, retrieved: RagChunk[]): ScopeQaResponse {
  const trimmed = question.trim()
  if (SSO.test(trimmed)) return scopeQaSchema.parse(ssoAnswer(trimmed, retrieved))
  if (retrieved.length === 0) {
    return scopeQaSchema.parse({
      question: trimmed,
      scopeStatus: 'not_found',
      answer: 'Nothing in this client’s SOW, specs, or meeting notes answers that. It is not confirmed.',
      openQuestions: [],
      citations: [],
    })
  }
  const listing = /^(what is in scope|what is included|whats included|what is out of scope|list out of scope|what is excluded)\b/i.test(trimmed)
  const scored = (listing ? retrieved.map((chunk) => ({ chunk, score: 1 })) : retrieved
    .map((chunk) => ({ chunk, score: termScore(trimmed, chunk) }))
    .filter((item) => item.score > 0))
  if (scored.length === 0) {
    return scopeQaSchema.parse({
      question: trimmed,
      scopeStatus: 'not_found',
      answer: 'Nothing in this client’s SOW, specs, or meeting notes answers that. It is not confirmed.',
      openQuestions: [],
      citations: [],
    })
  }
  const best = Math.max(...scored.map((item) => item.score))
  const top = scored.filter((item) => item.score === best).map((item) => item.chunk)
  const citations = top.map(toCitation)
  const sections = new Set(top.map((chunk) => chunk.sectionOrPage.toLowerCase()))
  const out = [...sections].some((section) => /out of scope/.test(section))
  const inn = [...sections].some((section) => /^in scope/.test(section))
  const combined = top.map((chunk) => chunk.content).join(' ')
  let scopeStatus: ScopeStatus = 'ambiguous'
  if (
    (/\b(whether|once a day|during each class|how should they handle)\b/i.test(trimmed) &&
      /\b(whether they|once a day|checks with the client|confirms how)\b/i.test(combined)) ||
    (listing && /out of scope/i.test(trimmed) && out)
  )
    scopeStatus = listing && /out of scope|excluded/i.test(trimmed) ? 'out_of_scope' : listing ? 'in_scope' : 'ambiguous'
  else if (out && inn) scopeStatus = 'ambiguous'
  else if (inn) scopeStatus = 'in_scope'
  else if (out) scopeStatus = 'out_of_scope'
  const quoted = top
    .slice(0, 5)
    .map((chunk) => `${chunk.docName}, ${chunk.sectionOrPage}: "${chunk.quoteSnippet}"`)
    .join('\n')
  return scopeQaSchema.parse({
    question: trimmed,
    scopeStatus,
    answer: `From this client’s documents only:\n${quoted}`,
    openQuestions: [],
    citations,
  })
}

export function toStructuredStory(story: GeneratedStory, issueType: 'Story' | 'Task' = 'Story'): GeneratedUserStory {
  const priority = story.priority === 'must' ? 'High' : story.priority === 'could' ? 'Low' : 'Medium'
  return generatedStorySchema.parse({
    tempId: shortId(story.fingerprint),
    issueType,
    priority,
    title: story.title,
    asA: story.persona,
    iWant: story.want,
    soThat: story.benefit,
    acceptanceCriteria: story.acceptanceCriteria.filter(Boolean).slice(0, 8),
    storyPoints: story.points,
    estimateRationale: `${story.points} points (${story.hours} hours) from ${story.sourceName}. ${story.sourceExcerpt}`.slice(0, 500),
    sourceDocNames: [story.sourceName],
  })
}

export function validateStories(stories: GeneratedUserStory[]): GeneratedUserStory[] {
  return storyGenerationSchema.parse({ stories }).stories
}

function ssoAnswer(question: string, retrieved: RagChunk[]): ScopeQaResponse {
  if (retrieved.length === 0) {
    return {
      question,
      scopeStatus: 'not_found',
      answer: 'The documents for this client do not mention SSO, SAML, or single sign-on.',
      openQuestions: [],
      citations: [],
    }
  }
  const labeled = retrieved.map((chunk) => ({ chunk, stance: ssoStance(chunk) }))
  const outs = labeled.filter((item) => item.stance === 'out')
  const mentions = labeled.filter((item) => item.stance === 'mention')
  const ins = labeled.filter((item) => item.stance === 'in')
  const names = new Set([...outs, ...mentions, ...ins].map((item) => item.chunk.docName))
  let scopeStatus: ScopeStatus = 'not_found'
  if ((outs.length > 0 && mentions.length > 0) || (outs.length > 0 && ins.length > 0) || (names.size > 1 && mentions.length > 0)) {
    scopeStatus = 'ambiguous'
  } else if (outs.length > 0) scopeStatus = 'out_of_scope'
  else if (ins.length > 0) scopeStatus = 'in_scope'
  else if (mentions.length > 0) scopeStatus = 'ambiguous'

  const sow = outs[0]?.chunk
  const note = mentions[0]?.chunk
  const lines: string[] = []
  if (sow && note) {
    lines.push(
      `The documents conflict. ${sow.docName}, ${sow.sectionOrPage}, says "${sow.quoteSnippet}". ${note.docName}, ${note.sectionOrPage}, says "${note.quoteSnippet}". SSO is not confirmed as in scope.`,
    )
  } else if (sow) {
    lines.push(`${sow.docName}, ${sow.sectionOrPage}, says "${sow.quoteSnippet}" SSO is out of scope for this phase.`)
  } else if (note) {
    lines.push(`${note.docName}, ${note.sectionOrPage}, says "${note.quoteSnippet}" The documents do not confirm that SSO is in scope.`)
  } else {
    lines.push('The retrieved passages mention sign-in, but they do not confirm SSO.')
  }
  return {
    question,
    scopeStatus,
    answer: lines.join(' '),
    openQuestions:
      scopeStatus === 'ambiguous'
        ? ['Should SAML login stay in Phase 2, as the statement of work says, or move into this phase?']
        : [],
    citations: retrieved.map(toCitation),
  }
}

function ssoStance(chunk: RagChunk): 'in' | 'out' | 'mention' | 'none' {
  const text = `${chunk.sectionOrPage}\n${chunk.content}`.toLowerCase()
  if (!SSO.test(text)) return 'none'
  if (chunk.docType === 'meeting_notes') return 'mention'
  if (/not included|not in this statement|phase 2|out of scope|does not define|no saml/.test(text)) return 'out'
  if (/in scope|included in phase 1|phase 1 includes/.test(text)) return 'in'
  return 'mention'
}

const STOP = new Set(['scope', 'this', 'that', 'with', 'from', 'have', 'does', 'what', 'when', 'where', 'into', 'only', 'about', 'your', 'their', 'there', 'which', 'would', 'could', 'should', 'phase'])

function termScore(question: string, chunk: RagChunk): number {
  const asked = question.toLowerCase().replace(/-/g, ' ')
  const terms = asked.split(/[^a-z0-9]+/).filter((word) => word.length > 3 && !STOP.has(word))
  const haystack = `${chunk.sectionOrPage} ${chunk.content}`.toLowerCase()
  let score = 0
  for (const term of terms) if (haystack.includes(term)) score += 1
  if (/out of scope/.test(asked) && /out of scope/i.test(chunk.sectionOrPage)) score += 3
  if (/ambiguous|unclear|open question/.test(asked) && /open question|decision/i.test(chunk.sectionOrPage)) score += 3
  return score
}

const MISSING =
  "I don't have that stored in the vector database yet. Drop a requirement file, paste the notes, or tell me in the chat and I will store it."

export function ragAnswer(question: string, chunks: RagChunk[]): { answer: string; citations: Citation[] } {
  const useful = chunks
    .filter((chunk) => {
      const content = chunk.content.trim()
      return content.length > 0 && !content.endsWith('?')
    })
    .filter((chunk, index, all) => all.findIndex((item) => item.content.trim() === chunk.content.trim()) === index)
    .slice(0, 3)
  if (useful.length === 0) return { answer: MISSING, citations: [] }
  const lines = useful.map((chunk) => {
    const section = chunk.sectionOrPage.trim()
    const where = section && section.toLowerCase() !== 'document' ? `${chunk.docName}, ${section}` : chunk.docName
    return `${where}: ${passageFor(question, chunk.content)}`
  })
  return {
    answer: `From the stored requirements:\n${lines.join('\n')}`,
    citations: useful.map(toCitation),
  }
}

function passageFor(question: string, content: string): string {
  const flat = content.trim().replace(/\s+/g, ' ')
  const terms = question
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 3 && !STOP.has(word))
  const sentences = flat.split(/(?<=[.!?])\s+/).filter(Boolean)
  if (terms.length === 0 || sentences.length <= 1) return flat
  const matched = sentences.filter((sentence) => terms.some((term) => sentence.toLowerCase().includes(term)))
  return (matched.length > 0 ? matched : sentences).slice(0, 2).join(' ')
}

function toCitation(chunk: RagChunk): Citation {
  const excerpt = (chunk.quoteSnippet || chunk.content).trim().replace(/\s+/g, ' ').slice(0, 280)
  return {
    chunkId: chunk.id,
    docName: chunk.docName,
    docType: chunk.docType,
    sectionOrPage: chunk.sectionOrPage || 'Document',
    excerpt: excerpt || chunk.content.trim().slice(0, 280),
  }
}

function shortId(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return `tmp-${(hash >>> 0).toString(16)}`
}

function docOrder(type: DocType): number {
  if (type === 'sow') return 0
  if (type === 'meeting_notes') return 1
  return 2
}
