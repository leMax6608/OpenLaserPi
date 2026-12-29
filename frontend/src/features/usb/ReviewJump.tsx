import { ArrowRight } from 'lucide-react'
import { Button } from '../../components/ui'
import './survey.css'

// Only reveal and focus the next field. A click must never confirm a check,
// open a port, change a selection or submit an operation on the user's behalf.
export function ReviewJump({
  field,
  label,
  disabled,
}: {
  field: string
  label: string
  disabled: boolean
}) {
  return (
    <Button
      className="survey-next"
      variant="ghost"
      disabled={disabled}
      onClick={(event) => {
        const scope = event.currentTarget.closest('.survey-result')
        const input = scope?.querySelector<HTMLElement>('[data-survey="' + CSS.escape(field) + '"]')
        if (!input) return
        const details = input.closest('details')
        if (details) details.open = true
        input.focus({ preventScroll: true })
        const visible = input.closest('.field, label') ?? input
        visible.scrollIntoView({ block: 'center', inline: 'nearest' })
      }}
    >
      {label}
      <ArrowRight />
    </Button>
  )
}
