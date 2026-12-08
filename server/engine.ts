const POINT_SCALE = [1, 2, 3, 5, 8, 13] as const

type PointValue = (typeof POINT_SCALE)[number]
type Priority = 'must' | 'should' | 'could'
type StoryStatus = 'draft' | 'approved' | 'rejected' | 'pushed'

export type ScopeBrief = {
  summary: string
  inScope: string[]
  outOfScope: string[]
  assumptions: string[]
  openQuestions: string[]
  truncated: boolean
}

export type SourceDoc = {
  name: string
  text: string
}

export type GeneratedStory = {
  title: string
  persona: string
  want: string
  benefit: string
  acceptanceCriteria: string[]
  points: PointValue
  hours: number
  priority: Priority
  fingerprint: string
  sourceName: string
  sourceExcerpt: string
}

export type Analysis = {
  brief: ScopeBrief
  stories: GeneratedStory[]
}

export type AnswerStory = {
  title: string
  want: string
  sourceExcerpt: string
  points: number
  status: StoryStatus
  column: string | null
}

type Section = 'overview' | 'in' | 'out' | 'assume' | 'questions' | 'requirements' | 'body'

const STORY_CAP = 24

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'to', 'of', 'in', 'on', 'for', 'with', 'is', 'are', 'was',
  'were', 'be', 'this', 'that', 'it', 'we', 'our', 'from', 'by', 'as', 'at', 'what', 'which',
  'who', 'how', 'when', 'where', 'why', 'do', 'does', 'did', 'can', 'could', 'should', 'would',
  'please', 'me', 'us', 'about', 'into', 'their', 'there', 'any', 'if', 'not',
])

function clean(line: string): string {
  return line.replace(/\s+/g, ' ').trim()
}

function fingerprint(line: string): string {
  return line.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function classifyHeading(line: string): Section | null {
  const text = line
    .replace(/^#+\s*/, '')
    .replace(/[:#*]+/g, ' ')
    .trim()
    .toLowerCase()
  if (!text || text.length > 48) return null
  if (/out of scope|non-goals?|exclusions?|not in scope/.test(text)) return 'out'
  if (/^in scope|^scope$|objectives/.test(text)) return 'in'
  if (/^overview|^background|^context|^summary/.test(text)) return 'overview'
  if (/assumption/.test(text)) return 'assume'
  if (/open question|^questions?$|clarification/.test(text)) return 'questions'
  if (/^requirements|^functional/.test(text)) return 'requirements'
  return null
}

function isHeading(line: string): boolean {
  if (line.startsWith('#')) return classifyHeading(line) !== null || line.startsWith('#')
  if (line.length > 48 || /^(\s*[-*•]|\s*\d+[.)])\s+/.test(line)) return false
  return classifyHeading(line) !== null
}

function bulletBody(line: string): string | null {
  const match = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.+)$/)
  return match ? clean(match[1]) : null
}

function isContextSentence(line: string): boolean {
  return /^(this (document|file|note|draft)|overview|background|the following|note:)/i.test(line)
}

function isRequirementSentence(line: string): boolean {
  return (
    line.length > 30 &&
    line.length < 500 &&
    !line.endsWith('?') &&
    !isExclusion(line) &&
    /\b(shall|must|should|need to|needs to|required|will be able|can|could|lets|allows|able to)\b/i.test(line)
  )
}

function isWorkSentence(line: string): boolean {
  if (line.endsWith('?') || isExclusion(line) || isContextSentence(line)) return false
  if (/\b(needs? to confirm|confirms how|checks with the client|whether they|whether the client)\b/i.test(line)) return false
  if (isRequirementSentence(line)) return true
  return line.length >= 8 && line.length < 500
}

function splitSentences(line: string): string[] {
  const parts = line
    .split(/(?<=[.!?])\s+(?=[A-Z])/)
    .map(clean)
    .filter(Boolean)
  return parts.length > 0 ? parts : [clean(line)]
}

function isExclusion(sentence: string): boolean {
  return /\b(not part of (?:the|this) plan|not included|out of scope|is not in this statement|will not be built|are not part|can wait|complicated features like)\b/i.test(sentence)
}

function exclusionItems(sentence: string): string[] {
  const listed = sentence.match(/(?:features like|things like|tools like|such as)\s+(.+?)\s+(?:are not|is not|can wait)\b/i)
  if (!listed) return [sentence.replace(/\s+while\b[\s\S]*$/i, '').trim()]
  return listed[1]
    .split(/,|\band\b|\bor\b/i)
    .map((item) => item.trim())
    .filter((item) => item.length > 2)
}

function asQuestion(clause: string): string {
  const text = clause.trim().replace(/[?.]+$/, '')
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}?`
}

function questionClauses(sentence: string): string[] {
  const found: string[] = []
  const condition = sentence.match(/\bif\s+(.+?\bor\b.+?)(?:,| and whether|$)/i)
  if (condition) found.push(asQuestion(condition[1]))
  const whether = sentence.match(/\bwhether\s+(?:they|the client)\s+(.+?)(?:\?|$)/i)
  if (whether) found.push(asQuestion(whether[1]))
  const confirms = sentence.match(/confirms how they want to (.+?)(?:\.|$)/i)
  if (confirms) {
    found.push(asQuestion(`How should they ${confirms[1].trim()}`))
  }
  return found
}

function splitActions(sentence: string): string[] {
  const parts = sentence.split(/,\s+(?:and\s+)?(?=(?:add|change|mark|fix|view|pick|update|remove|show|send|export|see)\b)/i).map(clean)
  if (parts.length < 2) return [sentence]
  const subject = parts[0].match(/^(.*?\b(?:can|must|shall|should)\b)/i)?.[1]
  const actor = subject ?? (/\bstaff\b/i.test(sentence) ? 'Staff can' : 'The user can')
  return parts.map((part, index) => (index === 0 || /^(staff|the user)\b/i.test(part) ? part : `${actor} ${part}`))
}

function personaFor(text: string): string {
  if (/\b(staff|clerk|employee|admins?|operators?)\b/i.test(text)) return 'staff member'
  if (/\baudit\b/i.test(text)) return 'staff member'
  if (/\binspectors?\b/i.test(text)) return 'inspector'
  if (/\bapplicants?\b/i.test(text)) return 'applicant'
  if (/\bresidents?\b/i.test(text)) return 'resident'
  if (/\bpatients?\b/i.test(text)) return 'patient'
  if (/\bcardholders?\b/i.test(text)) return 'cardholder'
  if (/\bshoppers?\b/i.test(text)) return 'shopper'
  if (/\bengineers?\b/i.test(text)) return 'engineer'
  if (/\bservice desk\b/i.test(text)) return 'service desk agent'
  if (/\bemployees?\b/i.test(text)) return 'employee'
  if (/\bmanagers?\b/i.test(text)) return 'manager'
  if (/\bcustomers?\b/i.test(text)) return 'customer'
  return 'user'
}

function priorityFor(text: string): Priority {
  if (/\b(optional|nice to have|could)\b/i.test(text)) return 'could'
  if (/\b(must|shall|required)\b/i.test(text)) return 'must'
  return 'should'
}

function estimatePoints(text: string): PointValue {
  let weight = 2
  if (/\b(integrat\w*|third[- ]party|sso|oauth|api|payments?|migrat\w*)\b/i.test(text)) weight += 2
  if (/\b(password|sign in|signin|log in|login|authentication|register)\b/i.test(text)) weight += 1
  if (/\b(workflow|approval|permissions?|audit|real[- ]time|roles?)\b/i.test(text)) weight += 1
  if (/\b(dashboards?|reports?|analytics)\b/i.test(text)) weight += 1
  if (text.length > 160) weight += 1
  if (/\b(label|copy|typo|rename|static)\b/i.test(text)) weight -= 1
  weight = Math.max(0, Math.min(POINT_SCALE.length - 1, weight))
  return POINT_SCALE[weight]
}

function benefitFor(text: string): string {
  if (/\baudit|who viewed|log\b/i.test(text)) return 'access to the record can be traced later'
  if (/\b(messages?|secure message)\b/i.test(text)) return 'I can reach the right people without a separate channel'
  if (/\b(download|pdf|lab results?)\b/i.test(text)) return 'I can keep a copy of the results'
  if (/\bappointments?\b/i.test(text)) return 'I know when I need to be there'
  if (/\b(register|sign in|password|log in|login)\b/i.test(text)) return 'only the right person can open the record'
  if (/\bpublish/i.test(text)) return 'information goes out only when the team is ready'
  if (/\b(pay|bill|invoice)\b/i.test(text)) return 'payment status sits with the rest of the work'
  if (/\b(permits?|applications?)\b/i.test(text)) return 'I can see where the application stands'
  if (/\binspect/i.test(text)) return 'the inspection is tied to the right application'
  if (/\bnotif/i.test(text)) return 'I hear about a change without checking back'
  if (/\bpharmacy\b/i.test(text)) return 'the clinic knows where to send a prescription'
  if (/\b(csv|export|statement)\b/i.test(text)) return 'I can take the record with me'
  if (/\bdispute\b/i.test(text)) return 'a posted charge can be challenged with the required evidence'
  if (/\b(sso|single sign-on)\b/i.test(text)) return 'login matches what the statement of work actually includes'
  if (/\b(attendance|present|absent)\b/i.test(text)) return 'attendance for that day is recorded and can be corrected'
  if (/\bstudent/i.test(text)) return 'the student record stays current'
  if (/\b(it request|ticket|request)\b/i.test(text)) return 'the request can be tracked through to delivery'
  if (/\bdemo\b/i.test(text)) return 'the client can see the finished work'
  if (/\breturn\b/i.test(text)) return 'I can finish the return without calling the contact center'
  return 'the work described in the requirement is available'
}

function toWant(line: string): string {
  const system = /^(the )?(system|portal|application|app|platform)\b/i.test(line)
  let text = line.replace(
    /^(the )?(system|portal|application|app|platform|patients|patient|cardholders|cardholder|shoppers|shopper|users|user|clinic staff|staff members|staff|employees|employee|engineers|engineer|service desk|team|residents|resident|applicants|applicant|inspectors|inspector|customers|customer|managers|manager)\s+(can|could|must|shall|should|will|need to|needs to)\s+/i,
    '',
  )
  text = text.replace(/^(be able to)\s+/i, '')
  text = text.charAt(0).toLowerCase() + text.slice(1).replace(/\.$/, '')
  return system ? `the product to ${text}` : text
}

function acceptanceFor(line: string): string[] {
  const base = line.replace(/\.$/, '')
  const stated = `${base.charAt(0).toUpperCase()}${base.slice(1)}.`
  const criteria = [stated, 'The person can finish this in the product, without a side channel.']
  if (/\b(sign in|password|auth|register|log in)\b/i.test(line)) {
    criteria.push('Invalid credentials are rejected and no session is created.')
  } else if (/\b(download|pdf|export)\b/i.test(line)) {
    criteria.push('A missing or unreleased file shows a clear message instead of a broken download.')
  } else if (/\bmessage/i.test(line)) {
    criteria.push('The message is visible to the intended team and stored with a timestamp.')
  } else if (/\baudit|log\b/i.test(line)) {
    criteria.push('The log records the actor, the record, and the time.')
  } else if (/\bintegrat/i.test(line)) {
    criteria.push('A failed sync is visible to staff and does not silently drop records.')
  } else {
    criteria.push('The result is saved and still correct after a refresh.')
  }
  return criteria
}

function toStory(line: string, sourceName: string): GeneratedStory {
  const want = toWant(line)
  const points = estimatePoints(line)
  const titleSource = want.replace(/^the product to\s+/i, '')
  const clipped = titleSource.length > 72 ? `${titleSource.slice(0, 69).replace(/\s+\S*$/, '')}…` : titleSource
  const title = `${clipped.charAt(0).toUpperCase()}${clipped.slice(1)}`
  return {
    title,
    persona: personaFor(line),
    want,
    benefit: benefitFor(line),
    acceptanceCriteria: acceptanceFor(line),
    points,
    hours: points * 6,
    priority: priorityFor(line),
    fingerprint: fingerprint(line),
    sourceName,
    sourceExcerpt: line,
  }
}

function emptyBrief(summary: string): ScopeBrief {
  return {
    summary,
    inScope: [],
    outOfScope: [],
    assumptions: [],
    openQuestions: [],
    truncated: false,
  }
}

export function piecesForIndex(text: string): { section: string; content: string }[] {
  let section = 'Document'
  const pieces: { section: string; content: string }[] = []
  for (const raw of text.split(/\n/)) {
    const line = raw.trim()
    if (!line) continue
    const heading =
      (/^(overview|in scope|out of scope|assumptions|open questions|requirements|decisions)\b/i.test(line) && line.length < 48) ||
      (/^section\s+\d+/i.test(line) && line.length < 90)
    if (heading) {
      section = line.replace(/:$/, '')
      continue
    }
    for (const sentence of splitSentences(line)) {
      if (sentence.length < 8) continue
      const inBody = section === 'Document'
      const labeled = !inBody
        ? section
            : isExclusion(sentence)
              ? 'Out of scope'
              : isWorkSentence(sentence)
                ? 'In scope'
              : /\bwhether\s+(?:they|the client)\b|checks with the client|confirms how|needs? to confirm|\?$/.test(sentence)
              ? 'Open questions'
              : section
      pieces.push({ section: labeled, content: sentence })
    }
  }
  return pieces
}

export function analyzeDocuments(docs: SourceDoc[]): Analysis {
  const usable = docs.filter((doc) => doc.text.trim().length > 0)
  if (usable.length === 0) {
    return {
      brief: emptyBrief('Upload a requirements document to build the scope.'),
      stories: [],
    }
  }

  const overview: string[] = []
  const inScope: string[] = []
  const outOfScope: string[] = []
  const assumptions: string[] = []
  const openQuestions: string[] = []
  const requirements: { line: string; sourceName: string }[] = []
  const seen = new Set<string>()

  for (const doc of usable) {
    let section: Section = 'body'
    const lines = doc.text.split(/\r?\n/)
    for (const raw of lines) {
      const trimmed = raw.trim()
      if (!trimmed || /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) continue

      if (isHeading(trimmed)) {
        const next = classifyHeading(trimmed)
        if (next) section = next
        else if (trimmed.startsWith('#')) section = 'body'
        continue
      }

      if (trimmed.endsWith('?')) {
        openQuestions.push(bulletBody(trimmed) ?? clean(trimmed))
        if (section === 'questions') continue
      }

      for (const sentence of splitSentences(trimmed)) {
        const bullet = bulletBody(sentence)
        const text = bullet ?? sentence
        if (text.length < 12) continue
        if (isExclusion(text) || section === 'out') {
          if (isExclusion(text) || section === 'out') outOfScope.push(...(isExclusion(text) ? exclusionItems(text) : [text]))
          openQuestions.push(...questionClauses(sentence))
          continue
        }
        if (bullet && section === 'assume') {
          assumptions.push(text)
          continue
        }
        if (bullet && section === 'questions') {
          openQuestions.push(text)
          continue
        }
        if (section === 'overview') {
          overview.push(text)
          continue
        }
        if (section === 'assume') {
          assumptions.push(text)
          continue
        }
        if (section === 'questions' || text.endsWith('?')) {
          openQuestions.push(text)
          continue
        }
        if (bullet || section === 'in' || section === 'requirements' || isWorkSentence(text)) {
          for (const action of splitActions(text)) {
            if (section === 'in') inScope.push(action)
            const key = fingerprint(action)
            if (seen.has(key)) continue
            seen.add(key)
            requirements.push({ line: action, sourceName: doc.name })
          }
          continue
        }
        if (section === 'body' && text.length > 40) overview.push(text)
      }
    }
  }

  const unique = (items: string[]) => {
    const keys = new Set<string>()
    const result: string[] = []
    for (const item of items) {
      const key = fingerprint(item)
      if (!key || keys.has(key)) continue
      keys.add(key)
      result.push(item)
    }
    return result
  }

  const stories = requirements.slice(0, STORY_CAP).map((item) => toStory(item.line, item.sourceName))
  const summarySource = overview.join(' ') || usable.map((doc) => doc.text.replace(/\s+/g, ' ').trim()).join(' ')
  const summary = summarySource
    ? summarySource.length > 460
      ? `${summarySource.slice(0, 457).replace(/\s+\S*$/, '')}…`
      : summarySource
    : 'No overview was found. Stories were drafted from the requirement lines.'

  return {
    brief: {
      summary,
      inScope: unique(inScope.length > 0 ? inScope : requirements.map((item) => item.line)).slice(0, 12),
      outOfScope: unique(outOfScope).slice(0, 10),
      assumptions: unique(assumptions).slice(0, 8),
      openQuestions: unique(openQuestions).slice(0, 8),
      truncated: requirements.length > STORY_CAP,
    },
    stories,
  }
}

function keywords(question: string): string[] {
  return question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOPWORDS.has(word))
}

function bullets(items: string[], limit = 8): string {
  const shown = items.slice(0, limit).map((item) => `• ${item.replace(/\.$/, '')}.`)
  if (items.length > limit) shown.push(`• ${items.length - limit} more are listed on the stories tab.`)
  return shown.join('\n')
}

function topical(question: string, stories: AnswerStory[]): AnswerStory[] {
  const ignored = new Set(['estimate', 'estimates', 'story', 'stories', 'points', 'point', 'hours', 'hour', 'long', 'effort', 'approved', 'draft', 'total', 'scope', 'much', 'many'])
  const terms = keywords(question).filter((term) => !ignored.has(term))
  if (terms.length === 0) return stories
  const matched = stories.filter((story) => {
    const haystack = `${story.title} ${story.want} ${story.sourceExcerpt}`.toLowerCase()
    return terms.some((term) => haystack.includes(term))
  })
  return matched.length > 0 ? matched : stories
}

function estimateAnswer(question: string, stories: AnswerStory[]): string {
  const pool = topical(question, stories).filter((story) => story.status !== 'rejected')
  if (pool.length === 0) {
    return 'There are no draft or approved stories yet. Upload requirements, or approve a story, and I can total the range.'
  }
  const points = pool.reduce((sum, story) => sum + story.points, 0)
  const min = pool.reduce((sum, story) => sum + story.points * 4, 0)
  const max = pool.reduce((sum, story) => sum + story.points * 8, 0)
  const approved = pool.filter((story) => story.status === 'approved')
  const approvedPoints = approved.reduce((sum, story) => sum + story.points, 0)
  const narrowed = pool.length !== stories.filter((story) => story.status !== 'rejected').length
  const lead = narrowed
    ? `For the part of the backlog that matches this question (${pool.length} ${pool.length === 1 ? 'story' : 'stories'})`
    : `Across ${pool.length} draft and approved ${pool.length === 1 ? 'story' : 'stories'}`
  return [
    `${lead}: ${points} points, planned as ${min}–${max} hours.`,
    `Approved scope alone is ${approvedPoints} points.`,
    'One point is planned as 6 hours, not a fee. Rejected stories are left out.',
  ].join(' ')
}

export function answerQuestion(
  question: string,
  context: {
    clientName: string
    project: string
    documents: SourceDoc[]
    brief: ScopeBrief | null
    stories: AnswerStory[]
  },
): string {
  const query = question.trim()
  if (!query) return 'Ask a question about the uploaded requirements.'
  if (context.documents.length === 0 || context.documents.every((doc) => !doc.text.trim())) {
    return 'Upload a requirements document first. I only answer from what was uploaded for this client.'
  }

  const normalized = query.toLowerCase().replace(/-/g, ' ')
  const brief = context.brief

  if (/\b(who is the client|which client|what project|project name)\b/.test(normalized)) {
    return `${context.clientName} — ${context.project}. Answers stay inside this client's documents.`
  }

  if (/\b(sso|single sign-on|single sign on)\b/.test(normalized)) {
    const excluded = brief?.outOfScope.filter((item) => /sso|single sign-on|sign-on/i.test(item)) ?? []
    const login = brief?.inScope.filter((item) => /password|sign in|log in|login|email/i.test(item)) ?? []
    const parts = []
    if (login.length > 0) parts.push(`Sign-in that is in scope:\n\n${bullets(login)}`)
    if (excluded.length > 0) parts.push(`Out of scope:\n\n${bullets(excluded)}\n\nThese items were not turned into work tickets.`)
    if (parts.length > 0) return parts.join('\n\n')
  }

  if (/\b(out of scope|not included|excluded|won't|will not|non-goal)\b/.test(normalized)) {
    if (!brief || brief.outOfScope.length === 0) {
      return 'Nothing in the documents is clearly marked out of scope. If the client named exclusions in a call, add them to the document before treating them as agreed.'
    }
    return `Out of scope, as written in the documents:\n\n${bullets(brief.outOfScope)}\n\nThese items were not turned into stories.`
  }

  if (/\bassumption/.test(normalized)) {
    if (!brief || brief.assumptions.length === 0) {
      return 'The documents do not list assumptions. Anything the estimate depends on should be written down before approval.'
    }
    return `Assumptions the documents are carrying:\n\n${bullets(brief.assumptions)}\n\nIf one of these is wrong, the stories that depend on it need another look.`
  }

  if (/\b(open question|ambigu|unclear|unresolved|what.*(missing|ask)|clarif)/.test(normalized)) {
    if (!brief || brief.openQuestions.length === 0) {
      return 'No open questions are written in the documents. Read the draft stories before approval — a missing unhappy path is still worth asking about.'
    }
    return `Still unresolved in the documents:\n\n${bullets(brief.openQuestions)}\n\nI cannot close these from the text. The estimate stays soft until the client answers them.`
  }

  if (/\b(in scope|what is included|what.?s included|scope of)\b/.test(normalized)) {
    if (!brief || brief.inScope.length === 0) {
      return 'I could not separate an in-scope list. Look at the draft stories — they were taken from the requirement lines.'
    }
    return `In scope, from the documents:\n\n${bullets(brief.inScope, 8)}\n\n${brief.summary}`
  }

  if (/\b(estimate|how long|story points?|effort|hours|how much work)\b/.test(normalized)) {
    return estimateAnswer(normalized, context.stories)
  }

  if (/\b(user stor|what will we build|what are we building|backlog)\b/.test(normalized)) {
    const live = context.stories.filter((story) => story.status !== 'rejected')
    if (live.length === 0) return 'No stories have been drafted yet.'
    const lines = live.slice(0, 8).map((story) => `• ${story.title} (${story.points} pts, ${story.status})`)
    const extra = live.length > 8 ? `\n• ${live.length - 8} more are on the stories tab.` : ''
    return `Drafted from the requirements:\n\n${lines.join('\n')}${extra}`
  }

  if (/\b(summar)/.test(normalized) && brief) {
    return brief.summary
  }

  const terms = keywords(normalized)
  const scored: { score: number; line: string; name: string }[] = []
  for (const doc of context.documents) {
    const sentences = doc.text
      .split(/\n|(?<=[.?!])\s+/)
      .map((line) => clean(line))
      .filter((line) => line.length > 25)
    for (const line of sentences) {
      const haystack = line.toLowerCase()
      let score = 0
      for (const term of terms) {
        if (haystack.includes(term)) score += term.length > 5 ? 2 : 1
      }
      if (score > 0) scored.push({ score, line, name: doc.name })
    }
  }
  scored.sort((a, b) => b.score - a.score)
  const top = scored.slice(0, 3)
  if (top.length === 0) {
    return `The documents for ${context.clientName} do not mention that. Raise it with the client before it becomes a story.`
  }
  const quoted = top.map((item) => `• From ${item.name}: ${item.line.replace(/\.$/, '')}.`).join('\n')
  return `The documents say:\n\n${quoted}\n\nThat is as far as the uploaded text goes on this point.`
}

export function prepareDocumentText(text: string): { ok: true; text: string } | { ok: false; message: string } {
  if (text.includes('\u0000')) {
    return { ok: false, message: 'That file is not plain text. Paste the requirements, or export them as .txt or .md.' }
  }
  const trimmed = text.trim()
  if (trimmed.startsWith('%PDF')) {
    return { ok: false, message: 'PDF parsing is not in this first version. Paste the text, or export it as .txt or .md.' }
  }
  if (trimmed.startsWith('PK')) {
    return { ok: false, message: 'Word documents are not parsed in this first version. Paste the text, or export it as .txt or .md.' }
  }
  if (trimmed.length === 0) {
    return { ok: false, message: 'Type a requirement before planning.' }
  }
  if (trimmed.length > 200_000) {
    return { ok: false, message: 'That document is over 200,000 characters. Split it and upload the parts that are in play.' }
  }
  return { ok: true, text: trimmed }
}
