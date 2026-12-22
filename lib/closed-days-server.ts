import { prisma } from './prisma'
import { closedDaysFromSettings, type ClosedDaysConfig } from './closed-days'

// The closed-days config straight from the settings table.
export async function loadClosedDays(): Promise<ClosedDaysConfig> {
  const rows = await prisma.setting.findMany({
    where: { OR: [{ key: { startsWith: 'hours.' } }, { key: { startsWith: 'closed.' } }] },
    select: { key: true, value: true },
  })
  return closedDaysFromSettings(Object.fromEntries(rows.map(r => [r.key, r.value])))
}
