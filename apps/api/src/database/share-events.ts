import { b3ShareEvents } from '@/database/database.schema'
import type { B3ShareEventRow } from '@/database/database.schema'
import type { Database } from '@/database/database.service'
import { SHARE_EVENTS_SEED_FILE, SHARE_EVENTS_SEED_HEADER, seedRows, shareEventSeedRowOf } from '@/database/seed-file'

export async function replaceB3ShareEvents(db: Database): Promise<number> {
  const rows: B3ShareEventRow[] = []
  for await (const row of seedRows(SHARE_EVENTS_SEED_FILE, SHARE_EVENTS_SEED_HEADER, shareEventSeedRowOf)) {
    if (row) rows.push(row)
  }
  await db.transaction(async (tx) => {
    await tx.delete(b3ShareEvents)
    if (rows.length > 0) await tx.insert(b3ShareEvents).values(rows).onConflictDoNothing()
  })
  return rows.length
}
