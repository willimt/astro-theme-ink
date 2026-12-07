/** Strip Markdown markup and count CJK characters + Latin word tokens. */
export function countWords(raw: string): number {
  const plain = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, ' $1 ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/[*_~]{1,3}([^*_~]+)[*_~]{1,3}/g, '$1')
    .replace(/[|\-*+]\s+/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!plain) return 0
  const cjk = (plain.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length
  const latin = (
    plain.replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ').match(/\S+/g) || []
  ).length
  return cjk + latin
}

export interface HeatmapCell {
  date: string
  count: number
  level: 0 | 1 | 2 | 3 | 4
}

export interface ArchiveStats {
  totalPosts: number
  totalWords: number
  firstYear: number | null
  lastYear: number | null
  heatmap: {
    weeks: HeatmapCell[][]
    maxCount: number
    activeDays: number
  }
}

function utcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** Compute colophon statistics and a 52-week static writing heatmap ending at the latest week. */
export function buildArchiveStats(
  posts: Array<{ publishDate: Date; body?: string }>,
  now = new Date()
): ArchiveStats {
  const counts = new Map<string, number>()
  let totalWords = 0
  let firstYear: number | null = null
  let lastYear: number | null = null
  let latestMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())

  for (const post of posts) {
    totalWords += countWords(post.body ?? '')
    const d = post.publishDate
    const year = d.getUTCFullYear()
    if (firstYear === null || year < firstYear) firstYear = year
    if (lastYear === null || year > lastYear) lastYear = year
    const dayMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
    if (dayMs > latestMs) latestMs = dayMs
    const key = utcDayKey(new Date(dayMs))
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  const end = new Date(latestMs)
  // Advance to Saturday (day 6) so the final week column is complete.
  end.setUTCDate(end.getUTCDate() + (6 - end.getUTCDay()))
  const totalDays = 52 * 7
  const start = new Date(end)
  start.setUTCDate(start.getUTCDate() - (totalDays - 1))

  const rawDays: Array<{ date: string; count: number }> = []
  let maxCount = 0
  let activeDays = 0
  for (let i = 0; i < totalDays; i++) {
    const day = new Date(start)
    day.setUTCDate(start.getUTCDate() + i)
    const key = utcDayKey(day)
    const count = counts.get(key) ?? 0
    if (count > 0) activeDays++
    if (count > maxCount) maxCount = count
    rawDays.push({ date: key, count })
  }

  const levelFor = (count: number): 0 | 1 | 2 | 3 | 4 => {
    if (count <= 0) return 0
    if (maxCount <= 1) return 3
    const ratio = count / maxCount
    if (ratio <= 0.25) return 1
    if (ratio <= 0.5) return 2
    if (ratio <= 0.75) return 3
    return 4
  }

  const weeks: HeatmapCell[][] = []
  for (let w = 0; w < 52; w++) {
    weeks.push(
      rawDays.slice(w * 7, w * 7 + 7).map((entry) => ({
        ...entry,
        level: levelFor(entry.count)
      }))
    )
  }

  return {
    totalPosts: posts.length,
    totalWords,
    firstYear,
    lastYear,
    heatmap: { weeks, maxCount, activeDays }
  }
}
