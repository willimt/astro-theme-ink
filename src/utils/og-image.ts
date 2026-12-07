export interface PostOgInput {
  title: string
  dateLabel: string
  tags?: string[]
  siteTitle: string
  author: string
  palette?: 'ink' | 'fresh'
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

/** Approximate glyph width in font units so CJK and Latin titles wrap cleanly in SVG. */
function charUnits(char: string): number {
  return /[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(char) ? 1.85 : 1
}

export function wrapOgTitle(title: string, maxUnits = 27, maxLines = 3): string[] {
  const normalized = title.trim().replace(/\s+/g, ' ')
  if (!normalized) return ['Untitled']
  const lines: string[] = []
  let current = ''
  let currentUnits = 0

  const chars = Array.from(normalized)
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]
    const w = charUnits(ch)
    if (current && currentUnits + w > maxUnits) {
      // For Latin words, break at the previous space when possible.
      const lastSpace = current.lastIndexOf(' ')
      if (lastSpace > 0 && !/[\u2e80-\u9fff\uac00-\ud7af]/.test(ch)) {
        const head = current.slice(0, lastSpace).trimEnd()
        const tail = current.slice(lastSpace + 1) + ch
        lines.push(head)
        current = tail
        currentUnits = Array.from(current).reduce((sum, c) => sum + charUnits(c), 0)
      } else {
        lines.push(current.trimEnd())
        current = ch === ' ' ? '' : ch
        currentUnits = current ? w : 0
      }
      if (lines.length === maxLines) {
        const last = lines[maxLines - 1]
        lines[maxLines - 1] = last.replace(/[.,;:!?，。；：！？\s]*$/, '') + '…'
        return lines
      }
    } else {
      current += ch
      currentUnits += w
    }
  }
  if (current.trim()) lines.push(current.trim())
  return lines.slice(0, maxLines)
}

/** Render a 1200x630 book-cover SVG for posts without an explicit heroImage. */
export function buildPostOgSvg({
  title,
  dateLabel,
  tags = [],
  siteTitle,
  author,
  palette = 'ink'
}: PostOgInput): string {
  const theme =
    palette === 'fresh'
      ? { bg: '#f5f7fa', ink: '#242d38', soft: '#5e6b7c', accent: '#3b7a99', line: '#dce3ec' }
      : { bg: '#f7f1e5', ink: '#2b2319', soft: '#7d7060', accent: '#b3622f', line: '#dfd3bf' }

  const lines = wrapOgTitle(title)
  const fontSize = lines.length >= 3 ? 56 : 64
  const lineHeight = lines.length >= 3 ? 78 : 88
  const startY = lines.length === 1 ? 290 : lines.length === 2 ? 255 : 225
  const titleSvg = lines
    .map(
      (line, index) =>
        `<text x="96" y="${startY + index * lineHeight}" font-family="Georgia, 'Times New Roman', 'Noto Serif SC', 'Microsoft YaHei', serif" font-size="${fontSize}" font-weight="600" fill="${theme.ink}">${escapeXml(line)}</text>`
    )
    .join('\n  ')

  const tagSummary = tags
    .slice(0, 3)
    .map((t) => `#${t}`)
    .join('   ')
  const metaLine = [dateLabel, tagSummary].filter(Boolean).join('   ·   ')
  const footerText = [siteTitle, author].filter(Boolean).join(' — ')

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="${theme.bg}"/>
  <rect x="52" y="48" width="1096" height="534" rx="20" fill="none" stroke="${theme.accent}" stroke-opacity="0.28" stroke-width="2.5"/>
  <rect x="96" y="112" width="84" height="5" rx="2.5" fill="${theme.accent}"/>
  <text x="96" y="156" font-family="ui-sans-serif, system-ui, 'Microsoft YaHei', sans-serif" font-size="24" fill="${theme.soft}">${escapeXml(metaLine)}</text>
  ${titleSvg}
  <line x1="96" y1="504" x2="1104" y2="504" stroke="${theme.line}" stroke-width="1.5"/>
  <text x="96" y="544" font-family="Georgia, 'Times New Roman', 'Noto Serif SC', 'Microsoft YaHei', serif" font-size="26" fill="${theme.soft}">${escapeXml(footerText)}</text>
  <circle cx="1056" cy="534" r="14" fill="${theme.accent}"/>
  <circle cx="1088" cy="534" r="6" fill="${theme.accent}" fill-opacity="0.45"/>
</svg>`
}
