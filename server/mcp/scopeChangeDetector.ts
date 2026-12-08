export type ChangeKind = 'added' | 'removed' | 'modified'

export interface SowSection {
  sectionId: string
  heading: string
  body: string
}

export interface SowDocumentVersion {
  clientId: string
  docName: string
  version: string
  sections: SowSection[]
}

export interface ScopeChangeItem {
  sectionId: string
  heading: string
  changeKind: ChangeKind
  summary: string
  beforeText?: string
  afterText?: string
  requiresChangeOrder: boolean
}

export interface ScopeDiffReport {
  clientId: string
  fromVersion: string
  toVersion: string
  changes: ScopeChangeItem[]
}

export function detectScopeChanges(v1: SowDocumentVersion, v2: SowDocumentVersion): ScopeDiffReport {
  if (v1.clientId !== v2.clientId) {
    throw new Error('Cannot diff SOW versions across different clients')
  }
  const v1Map = new Map(v1.sections.map((section) => [section.sectionId, section]))
  const v2Map = new Map(v2.sections.map((section) => [section.sectionId, section]))
  const changes: ScopeChangeItem[] = []
  for (const id of new Set([...v1Map.keys(), ...v2Map.keys()])) {
    const prev = v1Map.get(id)
    const next = v2Map.get(id)
    if (!prev && next) {
      changes.push({
        sectionId: id,
        heading: next.heading,
        changeKind: 'added',
        summary: `Added section "${next.heading}" in ${v2.version}.`,
        afterText: next.body,
        requiresChangeOrder: true,
      })
    } else if (prev && !next) {
      changes.push({
        sectionId: id,
        heading: prev.heading,
        changeKind: 'removed',
        summary: `Removed section "${prev.heading}" from ${v2.version}.`,
        beforeText: prev.body,
        requiresChangeOrder: false,
      })
    } else if (prev && next && prev.body.trim() !== next.body.trim()) {
      const expansion = /phase\s*2|sso|saml|oidc|webhook|integration/i.test(next.body) && !/not in this statement|not included|phase 2/i.test(next.body)
      changes.push({
        sectionId: id,
        heading: next.heading,
        changeKind: 'modified',
        summary: `Updated "${next.heading}" between ${v1.version} and ${v2.version}.`,
        beforeText: prev.body,
        afterText: next.body,
        requiresChangeOrder: expansion || /sso|saml|webhook/i.test(next.body),
      })
    }
  }
  return { clientId: v1.clientId, fromVersion: v1.version, toVersion: v2.version, changes }
}
