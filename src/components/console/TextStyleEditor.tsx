import { useEffect, useRef } from 'react'
import { DEFAULT_TEXT_STYLE, TEXT_FONTS, TEXT_SIZE_RANGE, loadTextFont, textStyleCss, type TextAlign, type TextFont, type TextStyle } from '../../types/textStyle'
import { Fader, Label, Segmented, Toggle } from '../ui/controls'

const ALIGNS: { id: TextAlign; label: string }[] = [
  { id: 'left', label: '靠左' },
  { id: 'center', label: '置中' },
  { id: 'right', label: '靠右' },
]

/** Position, size and typeface of a TEXT cue, with a stage preview the text can be dragged around on. */
export function TextStyleEditor({ value, text, onChange }: { value: TextStyle | null; text: string; onChange: (style: TextStyle | null) => void }) {
  const stage = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const style = value ?? DEFAULT_TEXT_STYLE
  const patch = (p: Partial<TextStyle>) => onChange({ ...style, ...p })

  useEffect(() => {
    if (value) loadTextFont(value.font)
  }, [value])

  const moveTo = (e: React.PointerEvent) => {
    const r = stage.current?.getBoundingClientRect()
    if (!r) return
    const pct = (v: number) => Math.round(Math.min(100, Math.max(0, v * 100)))
    patch({ x: pct((e.clientX - r.left) / r.width), y: pct((e.clientY - r.top) / r.height) })
  }

  return (
    <div className="space-y-3" data-text-style>
      <Toggle checked={!!value} onChange={(on) => onChange(on ? { ...DEFAULT_TEXT_STYLE } : null)} label="自訂文字版面" description="調整位置、大小與字型；關閉則置中顯示" />
      {value && (
        <>
          <div>
            <Label hint="拖曳文字可移動">預覽</Label>
            <div
              ref={stage}
              className="@container relative aspect-video w-full cursor-crosshair touch-none overflow-hidden rounded-lg border border-line bg-black text-white select-none"
              onPointerDown={(e) => {
                dragging.current = true
                e.currentTarget.setPointerCapture(e.pointerId)
                moveTo(e)
              }}
              onPointerMove={(e) => dragging.current && moveTo(e)}
              onPointerUp={() => (dragging.current = false)}
              onPointerCancel={() => (dragging.current = false)}
              data-text-style-stage
            >
              <span className="pointer-events-none absolute top-1/2 left-0 h-px w-full bg-white/10" />
              <span className="pointer-events-none absolute top-0 left-1/2 h-full w-px bg-white/10" />
              <p className="pointer-events-none leading-snug font-semibold whitespace-pre-line" style={textStyleCss(style)}>
                {text || '文字'}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <Label hint={`${style.x}%`}>水平位置</Label>
              <Fader label="水平位置" value={style.x} onChange={(x) => patch({ x })} />
            </label>
            <label className="block">
              <Label hint={`${style.y}%`}>垂直位置</Label>
              <Fader label="垂直位置" value={style.y} onChange={(y) => patch({ y })} />
            </label>
          </div>
          <label className="block">
            <Label hint={`畫面寬度 ${style.size}%`}>大小</Label>
            <Fader label="大小" value={style.size} min={TEXT_SIZE_RANGE.min} max={TEXT_SIZE_RANGE.max} step={0.5} onChange={(size) => patch({ size })} />
          </label>
          <div>
            <Label>字型</Label>
            <Segmented<TextFont> columns={4} value={style.font} onChange={(font) => patch({ font })} options={TEXT_FONTS.map((f) => ({ id: f.id, label: f.label }))} />
          </div>
          <div>
            <Label>對齊</Label>
            <Segmented<TextAlign> value={style.align} onChange={(align) => patch({ align })} options={ALIGNS} />
          </div>
        </>
      )}
    </div>
  )
}
