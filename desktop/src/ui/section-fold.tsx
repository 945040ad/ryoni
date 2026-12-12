// From Orca, MIT. See licenses/orca-MIT.txt.
import { CaretDownIcon as ChevronDown } from "@phosphor-icons/react"
import type React from 'react'
import { cn } from '~/lib/utils'

/** The fold arrow of a top-level sidebar section header; it lights up with the header's `peer` fold button and shows with collapse-all. */
export function SidebarSectionFoldChevron({
  collapsed
}: {
  collapsed: boolean
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'pointer-events-none flex size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground/80 transition-[color,background-color,opacity] duration-[150ms,150ms,200ms] ease-out motion-reduce:transition-none peer-hover:bg-accent/50 peer-hover:text-foreground',
        // Why: an expanded section needs no fold hint at rest; collapsed keeps it so hidden content stays discoverable.
        !collapsed && 'opacity-60',
        !collapsed && 'group-hover/sidebar-header:duration-[150ms,150ms,300ms]',
        // Bot panel section headers have no sidebar-header group; their own fold button reveals it.
        !collapsed &&
          'peer-hover:opacity-100 peer-hover:duration-[150ms,150ms,300ms] peer-focus-visible:opacity-100'
      )}
    >
      <ChevronDown
        className={cn(
          'size-3 transition-transform motion-reduce:transition-none',
          collapsed && '-rotate-90'
        )}
      />
    </span>
  )
}
