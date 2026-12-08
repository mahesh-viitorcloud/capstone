import type { SowDocumentVersion } from './scopeChangeDetector.ts'

const VERSIONS: SowDocumentVersion[] = [
  {
    clientId: 'viitorcloud',
    docName: 'ViitorCloud_SOW_v1.md',
    version: 'v1',
    sections: [
      {
        sectionId: '4.2',
        heading: 'Authentication',
        body: 'Phase 1 sign-in is company email and password. Single sign-on, including SAML, is Phase 2 and is not in this statement of work.',
      },
      {
        sectionId: '5.1',
        heading: 'IT requests',
        body: 'Employees can raise an IT request with a category, a description, and one attachment. The service desk assigns it and engineers move it to resolved.',
      },
      {
        sectionId: '5.2',
        heading: 'Delivery view',
        body: 'Managers can see open requests and the agreed delivery date for each one.',
      },
    ],
  },
  {
    clientId: 'viitorcloud',
    docName: 'ViitorCloud_SOW_v2.md',
    version: 'v2',
    sections: [
      {
        sectionId: '4.2',
        heading: 'Authentication & SSO',
        body: 'Phase 1 now includes SAML SSO alongside company email and password login.',
      },
      {
        sectionId: '5.1',
        heading: 'IT requests',
        body: 'Employees can raise an IT request with a category, a description, and one attachment. The service desk assigns it and engineers move it to resolved.',
      },
      {
        sectionId: '5.2',
        heading: 'Delivery view',
        body: 'Managers can see open requests and the agreed delivery date for each one.',
      },
      {
        sectionId: '6.0',
        heading: 'Audit webhooks',
        body: 'Real-time webhook events for sign-in and request status changes.',
      },
    ],
  },
]

export function sowVersion(clientId: string, version: string): SowDocumentVersion | undefined {
  return VERSIONS.find((item) => item.clientId === clientId && item.version === version)
}
