import { useRef, useState, type ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from './ui'

export function CopyValue({
  value,
  label,
  copyLabel,
  copiedLabel,
  hint,
  compact,
  fallbackOnly,
  actions,
}: {
  value: string
  label: string
  copyLabel: string
  copiedLabel: string
  hint: string
  compact?: boolean
  fallbackOnly?: boolean
  actions?: ReactNode
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  const [state, report] = useState<'default' | 'copied' | 'selected'>('default')
  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value)
        report('copied')
        return
      }
    } catch {
      // Clipboard access may be missing on the LAN or denied by the browser.
    }
    const input = field.current
    if (!input) return
    input.hidden = false
    input.focus()
    input.select()
    input.setSelectionRange(0, input.value.length)
    report('selected')
  }
  return (
    <div className="stack small-gap">
      <textarea
        ref={field}
        hidden={fallbackOnly && state !== 'selected'}
        className={compact ? 'copy-address' : 'command-line'}
        rows={compact ? 1 : undefined}
        dir="ltr"
        aria-label={label}
        readOnly
        spellCheck={false}
        value={value}
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="row">
        <Button onClick={() => void copy()}>
          {state === 'copied' ? <Check /> : <Copy />}
          {state === 'copied' ? copiedLabel : copyLabel}
        </Button>
        {actions}
        {state === 'selected' && <small role="status">{hint}</small>}
      </div>
    </div>
  )
}
