/*
 * Layout of a TEXT cue on stage: where the text sits, how big it is and which typeface it uses.
 * Position and size are relative to the stage (percent of its width / height), so a phone, the projector and the
 * console preview all show the same layout.
 */
import type { CSSProperties } from 'react'

export type TextAlign = 'left' | 'center' | 'right'
export type TextFont = 'sans' | 'serif' | 'kai' | 'mono'

export interface TextStyle {
  /** Anchor point, 0–100 % of the stage width (the left edge, centre or right edge of the text, by `align`). */
  x: number
  /** Vertical centre of the text, 0–100 % of the stage height. */
  y: number
  /** Font size, % of the stage width. */
  size: number
  font: TextFont
  align: TextAlign
}

export const DEFAULT_TEXT_STYLE: TextStyle = { x: 50, y: 50, size: 8, font: 'sans', align: 'center' }
export const TEXT_SIZE_RANGE = { min: 2, max: 30 }

/** `google`: the Google Fonts family loaded on demand; null = already available on every device. */
export const TEXT_FONTS: { id: TextFont; label: string; stack: string; google: string | null }[] = [
  { id: 'sans', label: '黑體', stack: 'var(--font-sans)', google: null },
  { id: 'serif', label: '明體', stack: '"Noto Serif TC", "PingFang TC", serif', google: 'Noto Serif TC:wght@400;700' },
  { id: 'kai', label: '楷書', stack: '"LXGW WenKai TC", "Kaiti TC", "BiauKai", serif', google: 'LXGW WenKai TC:wght@400;700' },
  { id: 'mono', label: '等寬', stack: 'var(--font-mono)', google: null },
]

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback

export function normalizeTextStyle(raw: unknown): TextStyle | null {
  if (!raw || typeof raw !== 'object') return null
  const s = raw as Partial<TextStyle>
  const d = DEFAULT_TEXT_STYLE
  return {
    x: clamp(s.x, 0, 100, d.x),
    y: clamp(s.y, 0, 100, d.y),
    size: clamp(s.size, TEXT_SIZE_RANGE.min, TEXT_SIZE_RANGE.max, d.size),
    font: TEXT_FONTS.some((f) => f.id === s.font) ? (s.font as TextFont) : d.font,
    align: s.align === 'left' || s.align === 'right' ? s.align : 'center',
  }
}

/** Absolute placement inside a positioned stage box that is a size container (or the viewport, without one). */
export function textStyleCss(style: TextStyle): CSSProperties {
  const shift = style.align === 'left' ? '0%' : style.align === 'right' ? '-100%' : '-50%'
  return {
    position: 'absolute',
    left: `${style.x}%`,
    top: `${style.y}%`,
    transform: `translate(${shift}, -50%)`,
    width: 'max-content',
    maxWidth: '94cqw',
    fontSize: `${style.size}cqw`,
    fontFamily: TEXT_FONTS.find((f) => f.id === style.font)?.stack,
    textAlign: style.align,
  }
}

const loaded = new Set<string>()
/** Add the Google Fonts stylesheet for a typeface once per page. */
export function loadTextFont(font: TextFont) {
  const family = TEXT_FONTS.find((f) => f.id === font)?.google
  if (!family || loaded.has(family) || typeof document === 'undefined') return
  loaded.add(family)
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, '+')}&display=swap`
  document.head.appendChild(link)
}
