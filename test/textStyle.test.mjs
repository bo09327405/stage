import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_TEXT_STYLE, normalizeTextStyle, textStyleCss } from '../src/types/textStyle.ts'

test('a cue without a text style keeps the classic centred look', () => {
  assert.equal(normalizeTextStyle(undefined), null)
  assert.equal(normalizeTextStyle(null), null)
})

test('stored text styles are clamped and unknown values fall back', () => {
  assert.deepEqual(normalizeTextStyle({ x: 140, y: -5, size: 99, font: 'comic', align: 'justify' }), { x: 100, y: 0, size: 30, font: 'sans', align: 'center' })
  assert.deepEqual(normalizeTextStyle({}), DEFAULT_TEXT_STYLE)
})

test('the anchor follows the alignment', () => {
  const css = (align) => textStyleCss({ ...DEFAULT_TEXT_STYLE, align }).transform
  assert.equal(css('left'), 'translate(0%, -50%)')
  assert.equal(css('center'), 'translate(-50%, -50%)')
  assert.equal(css('right'), 'translate(-100%, -50%)')
})
