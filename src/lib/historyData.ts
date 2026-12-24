/**
 * Derivations for the History screen — grouping logs into days, and working
 * out what a single day actually held (both what was recorded and what the
 * schedule expected but never got).
 *
 * Kept separate from homeData.ts because these answer a different question:
 * homeData is "what needs attention now", this is "what happened, and when".
 */
import { endOfDay, endOfMonth, startOfDay, startOfMonth } from 'date-fns'
import type { DoseLog, Protocol } from './db'
import { contextOf, loggedTimesFor, MISSED_THRESHOLD_HOURS } from './homeData'
import { findUnloggedInRange, type Occurrence } from './schedule'
import { toIsoDate } from './dates'

// ---------------------------------------------------------------------------
// Month calendar
// ---------------------------------------------------------------------------

/** What one calendar day held, for the month grid's markers. */
export interface DayMarks {
  taken: number
  skipped: number
  /** Scheduled, never logged, and past the missed threshold. */
  missed: number
  /** Scheduled and not logged yet, but not missed either (still ahead, or only just due). */
  scheduled: number
}

/** An expected dose with no log, for the selected day's list. */
interface DaySlot {
  protocol: Protocol
  occurrence: Occurrence
  /** Past the missed threshold — offered for backfill, like Home's catch-up. */
  isMissed: boolean
  /** Still ahead of now. */
  isFuture: boolean
}

/**
 * Unlogged occurrences of active protocols within [from, to]. Only active
 * protocols: a paused one expected nothing, so its schedule mustn't paint
 * the calendar with misses. (History's list still shows everything logged,
 * paused or not — logs are records, this is expectation.)
 */
function unloggedSlots(protocols: Protocol[], doseLogs: DoseLog[], from: Date, to: Date, now: Date): DaySlot[] {
  const missedBefore = now.getTime() - MISSED_THRESHOLD_HOURS * 60 * 60 * 1000
  const slots: DaySlot[] = []
  for (const protocol of protocols) {
    if (!protocol.isActive) continue
    for (const occurrence of findUnloggedInRange(contextOf(protocol), from, to, loggedTimesFor(protocol, doseLogs))) {
      const at = occurrence.scheduledAt.getTime()
      slots.push({ protocol, occurrence, isMissed: at <= missedBefore, isFuture: at > now.getTime() })
    }
  }
  return slots.sort((a, b) => a.occurrence.scheduledAt.getTime() - b.occurrence.scheduledAt.getTime())
}

/** Markers for every day of `month` that held anything, keyed yyyy-MM-dd. Days with nothing are absent. */
export function computeMonthMarks(
  protocols: Protocol[],
  doseLogs: DoseLog[],
  month: Date,
  now: Date,
): Map<string, DayMarks> {
  const from = startOfMonth(month)
  const to = endOfMonth(month)
  const marks = new Map<string, DayMarks>()
  const markFor = (key: string): DayMarks => {
    let m = marks.get(key)
    if (!m) {
      m = { taken: 0, skipped: 0, missed: 0, scheduled: 0 }
      marks.set(key, m)
    }
    return m
  }

  for (const log of doseLogs) {
    const at = new Date(log.administeredAt)
    if (at < from || at > to) continue
    markFor(toIsoDate(at))[log.status] += 1
  }
  for (const slot of unloggedSlots(protocols, doseLogs, from, to, now)) {
    const m = markFor(slot.occurrence.date)
    if (slot.isMissed) m.missed += 1
    else m.scheduled += 1
  }
  return marks
}

/** The unlogged expected doses of one day — what the selected day's list shows under its logs. */
export function computeDaySlots(protocols: Protocol[], doseLogs: DoseLog[], day: Date, now: Date): DaySlot[] {
  return unloggedSlots(protocols, doseLogs, startOfDay(day), endOfDay(day), now)
}
