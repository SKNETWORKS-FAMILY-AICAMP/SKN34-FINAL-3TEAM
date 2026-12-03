const quotePairs: Record<string, string> = { '“': '”', '‘': '’', '「': '」', '『': '』', '«': '»', '‹': '›' }
const terminal = /[.!?。！？…]/u
const word = /[\p{Script=Latin}\p{N}]/u

/** Keep author-written paragraphs; otherwise group complete sentences in pairs.
 * Every returned part is an unchanged source slice, including its whitespace.
 */
export function narrativeParagraphs(text: string): string[] {
  const paragraphs: string[] = []
  let start = 0
  for (const match of text.matchAll(/\n\s*\n/g)) {
    const end = match.index + match[0].length
    if (!text.slice(start, end).trim()) continue
    paragraphs.push(text.slice(start, end))
    start = end
  }
  const tail = text.slice(start)
  if (tail.trim() || !paragraphs.length) paragraphs.push(tail)
  else paragraphs[paragraphs.length - 1] += tail
  if (paragraphs.length > 1) return paragraphs

  const sentences: string[] = []
  const quotes: string[] = []
  let quotedTerminal = false
  start = 0
  for (const part of new Intl.Segmenter('ko', { granularity: 'sentence' }).segment(text)) {
    const end = part.index + part.segment.length
    for (let index = part.index; index < end; index++) {
      const character = text[index]
      if (terminal.test(character)) quotedTerminal = quotes.length > 0
      if (!'"\'“”‘’「」『』«»‹›'.includes(character)) continue
      let slashes = 0
      for (let previous = index - 1; previous >= 0 && text[previous] === '\\'; previous--) slashes++
      if (slashes % 2) continue
      // Ignore Latin-word apostrophes without losing adjacent Korean quotes such as '생각'이라고.
      if ((character === "'" || character === '’') && word.test(text[index - 1] ?? '') && word.test(text[index + 1] ?? '')) continue
      if (quotes.at(-1) === character) quotes.pop()
      else if (quotePairs[character]) quotes.push(quotePairs[character])
      else if (character === '"' || character === "'") {
        // A trailing possessive apostrophe, as in students', does not open a quote.
        if (character === "'" && word.test(text[index - 1] ?? '')) continue
        quotes.push(character)
      }
    }
    // A closing quotation mark may already have emptied the stack, while the
    // terminal punctuation still belongs to the quoted question or statement.
    if (!quotes.length && !quotedTerminal) {
      sentences.push(text.slice(start, end))
      start = end
    }
  }
  if (start < text.length) sentences.push(text.slice(start))
  if (sentences.length <= 3) return [text]
  const count = Math.floor(sentences.length / 2)
  return Array.from({ length: count }, (_, index) =>
    sentences.slice(index * 2, index === count - 1 ? sentences.length : index * 2 + 2).join(''))
}
