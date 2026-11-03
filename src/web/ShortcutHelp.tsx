const SHORTCUTS: ReadonlyArray<readonly [string, string]> = [
  ['Roda do mouse', 'Zoom'],
  ['Shift + roda', 'Mover para os lados'],
  ['Arrastar', 'Mover o mapa'],
  ['Pinça / Ctrl + roda', 'Zoom no trackpad e no celular'],
  ['+  −  0', 'Aproximar, afastar, voltar'],
  ['Setas', 'Mover (Shift move mais)'],
  ['/', 'Buscar ação'],
  ['Clique na ação', 'Ver o histórico'],
  ['Clique no setor', 'Ampliar o setor'],
  ['Esc', 'Fechar ou voltar'],
  ['?', 'Mostrar esta ajuda'],
]

export function ShortcutHelp() {
  return (
    <div
      role="dialog"
      aria-label="Atalhos"
      className="absolute right-2 bottom-12 z-[6] w-72 rounded-md border border-line bg-panel/95 p-3 text-xs shadow-xl backdrop-blur"
    >
      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Atalhos</h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
        {SHORTCUTS.map(([keys, action]) => (
          <div key={keys} className="contents">
            <dt>
              <kbd className="rounded border border-line bg-surface px-1.5 py-px font-sans text-[11px] text-ink">{keys}</kbd>
            </dt>
            <dd className="self-center text-ink-muted">{action}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
