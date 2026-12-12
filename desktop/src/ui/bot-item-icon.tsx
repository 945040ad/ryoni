// From Orca, MIT. See licenses/orca-MIT.txt.
// An item's status glyph: Planned a dashed ring, In progress a still yellow ring with its right half
// filled (still, so a list of open items does not spin; the worker chip keeps the spinner), Waiting a
// grey ring with its lower half filled, Needs you an orange dot (grey once stale), Done a check,
// Canceled a slashed circle.
import { CheckCircleIcon as CircleCheck, ProhibitIcon as CircleSlash } from "@phosphor-icons/react"
import { cn } from '~/lib/utils'
import type { TaskStatus } from '../model'

type BotItemStatus = Exclude<TaskStatus, 'review'> | 'needs_you'

// Every glyph shares one 10 px box and 2 px stroke, so a group's rows read at one weight.
const BOX = 'size-2.5 shrink-0'
const RING = `${BOX} rounded-full border-2`

export function BotItemStatusIcon({
  status,
  stale = false,
  className
}: {
  status: BotItemStatus
  stale?: boolean
  className?: string
}): React.JSX.Element {
  switch (status) {
    case 'needs_you':
      return (
        <span
          aria-hidden
          className={cn(
            BOX,
            'rounded-full',
            stale ? 'bg-muted-foreground/60' : 'bg-agent-question',
            className
          )}
        />
      )
    case 'working':
      return (
        // Waiting's ring, yellow, with its right half filled.
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={4.8}
          className={cn(BOX, 'overflow-visible text-agent-working', className)}
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 4.4a7.6 7.6 0 0 1 0 15.2z" fill="currentColor" stroke="none" />
        </svg>
      )
    case 'waiting':
      return (
        // Match the visual weight of the Done and Canceled glyphs.
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={4.8}
          className={cn(BOX, 'overflow-visible text-muted-foreground', className)}
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M4.4 12a7.6 7.6 0 0 0 15.2 0z" fill="currentColor" stroke="none" />
        </svg>
      )
    case 'planned':
      return (
        <span
          aria-hidden
          className={cn(RING, 'border-dashed border-muted-foreground', className)}
        />
      )
    case 'done':
      return (
        <CircleCheck
          aria-hidden
          size={10}
          weight="fill"
          className={cn(BOX, 'text-status-success', className)}
        />
      )
    case 'canceled':
      return (
        <CircleSlash
          aria-hidden
          size={10}
          weight="bold"
          className={cn(BOX, 'text-muted-foreground', className)}
        />
      )
  }
}
