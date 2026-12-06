import test from 'node:test'
import assert from 'node:assert/strict'
import { narrativeParagraphs } from '../src/domain/reportNarrative.ts'

function check(text: string, expected: string[]) {
  const actual = narrativeParagraphs(text)
  assert.deepEqual(actual, expected)
  assert.equal(actual.join(''), text, 'paragraph grouping must not remove or rewrite source characters')
}

test('a quoted question and its following explanation remain in the same preview paragraph', () => {
  const first = '아이는 생각을 정리했습니다. “왜 이런 일이 생겼을까?”라는 질문에 이유를 덧붙였습니다. '
  const last = '다음 답변에서는 다른 관점도 살폈습니다. 앞으로도 근거를 연결해 볼 수 있습니다.'
  check(first + last, [first, last])
})

test('three actual sentences stay together when a quoted question looks like an extra sentence', () => {
  const text = '아이는 생각을 정리했습니다. 다음 답변에서는 다른 관점도 살폈습니다. “왜 이런 일이 생겼을까?”라는 질문에 마지막 근거까지 덧붙였습니다.'
  check(text, [text])
})

test('ASCII and curly single or double quotes preserve adjacent Korean explanation', () => {
  for (const [open, close] of [['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’']]) {
    const first = `첫 문장입니다. ${open}정말일까?${close}라고 묻고 답했습니다. `
    const last = '셋째 문장입니다. 넷째 문장입니다.'
    check(first + last, [first, last])
  }
})

test('nested quotations do not split at either closing quote', () => {
  for (const quoted of ['“친구는 ‘정말일까?’라고 물었어.”', '"친구는 \'정말일까?\'라고 물었어."', '「친구는 『정말일까?』라고 물었어。」']) {
    const first = `첫 문장입니다. ${quoted}라는 설명이 이어졌습니다. `
    const last = '셋째 문장입니다. 넷째 문장입니다.'
    check(first + last, [first, last])
  }
})

test('practical apostrophes do not keep later unquoted sentences inside a quotation', () => {
  const first = "James' answer is clear. It's supported. "
  const last = "The students’ ideas differ. Let’s compare them."
  check(first + last, [first, last])
  const quotedFirst = '첫 문장입니다. “It’s true?”라는 질문에 근거를 더했습니다. '
  const quotedLast = '셋째 문장입니다. 넷째 문장입니다.'
  check(quotedFirst + quotedLast, [quotedFirst, quotedLast])
})

test('normal prose groups two sentences and keeps a final odd sentence with the last pair', () => {
  const first = '하나입니다. 둘입니다. '
  const second = '셋입니다. 넷입니다. '
  const last = '다섯입니다.'
  check(first + second + last, [first, second + last])
  check(first + second, [first, second])
})

test('author-written blank paragraphs take precedence and preserve CRLF and spacing', () => {
  const first = '\r\n  첫 문장입니다. 둘입니다. 셋입니다. 넷입니다.\r\n \t\r\n'
  const second = '  “왜일까?”라고 물었습니다.\n\n'
  const last = '마지막 문단입니다.  \n'
  check(first + second + last, [first, second, last])
})

test('short, empty, whitespace-only and single-linebreak text keep their source intact', () => {
  for (const text of ['', ' \t\n\r\n ', '  짧은 기록  ', '처음입니다.\n다음입니다.', '“아직 끝나지 않은 질문? 그리고 이어지는 답.']) {
    check(text, [text])
  }
  const first = '  첫 문장입니다.\t 둘째입니다. \n'
  const last = '셋째입니다.  넷째입니다.  '
  check(first + last, [first, last])
})
