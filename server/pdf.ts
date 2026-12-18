import { extractText, getDocumentProxy } from 'unpdf'

export async function textFromPdf(bytes: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(bytes)
  const extracted = await extractText(pdf, { mergePages: true })
  const text = (Array.isArray(extracted.text) ? extracted.text.join('\n\n') : extracted.text).replace(/[ \t]+\n/g, '\n').trim()
  if (!text) {
    throw new Error('This PDF has no selectable text. Export it as a .txt file, or paste the text.')
  }
  return text
}
