export type SegmentedOption<T extends string> = {
  value: T
  label: string
  title?: string
  disabled?: boolean
}

type SegmentedControlProps<T extends string> = {
  label: string
  options: ReadonlyArray<SegmentedOption<T>>
  value: T
  onChange: (value: T) => void
  tone?: 'panel' | 'surface'
}

const TONE_CLASSES = { panel: 'bg-panel', surface: 'bg-surface' } as const

export function SegmentedControl<T extends string>({ label, options, value, onChange, tone = 'panel' }: SegmentedControlProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className={`flex w-fit rounded-md border border-line p-0.5 ${TONE_CLASSES[tone]}`}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          disabled={option.disabled}
          title={option.title}
          className="rounded px-2.5 py-1 text-xs font-semibold text-ink-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 aria-checked:bg-line aria-checked:text-ink"
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
