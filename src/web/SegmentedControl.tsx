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
  size?: 'regular' | 'small'
}

const TONE_CLASSES = { panel: 'bg-panel', surface: 'bg-surface' } as const

const SIZE_CLASSES = { regular: 'px-2.5 py-1 text-xs', small: 'px-1.5 py-0.5 text-[11px]' } as const

export function SegmentedControl<T extends string>({ label, options, value, onChange, tone = 'panel', size = 'regular' }: SegmentedControlProps<T>) {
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
          className={`rounded font-semibold text-ink-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 aria-checked:bg-line aria-checked:text-ink ${SIZE_CLASSES[size]}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
