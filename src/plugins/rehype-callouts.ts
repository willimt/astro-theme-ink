import type { Element, ElementContent, Root, RootContent } from 'hast'

const TYPES = ['note', 'tip', 'important', 'warning', 'caution'] as const
type CalloutType = (typeof TYPES)[number]

const LABELS: Record<CalloutType, { en: string; zh: string }> = {
  note: { en: 'Note', zh: '注' },
  tip: { en: 'Tip', zh: '提示' },
  important: { en: 'Important', zh: '重要' },
  warning: { en: 'Warning', zh: '注意' },
  caution: { en: 'Caution', zh: '警示' }
}

const MARKER =
  /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]+([^\r\n]*))?(?:\r?\n([\s\S]*))?$/i

export interface CalloutOptions {
  chinese?: boolean
}

function isElement(node: RootContent): node is Element {
  return node.type === 'element'
}

function isWhitespaceText(node: ElementContent): boolean {
  return node.type === 'text' && !node.value.trim()
}

function stripLeadingBreak(children: ElementContent[]): ElementContent[] {
  const rest = [...children]
  while (rest.length) {
    const first = rest[0]
    if (first.type === 'text') {
      const trimmed = first.value.replace(/^\r?\n/, '')
      if (!trimmed) {
        rest.shift()
        continue
      }
      rest[0] = { type: 'text', value: trimmed }
      break
    }
    if (first.type === 'element' && first.tagName === 'br') {
      rest.shift()
      continue
    }
    break
  }
  return rest
}

/** Convert GitHub-style `> [!NOTE]` blockquotes into semantic `<aside class="callout">` blocks. */
export default function rehypeCallouts(options: CalloutOptions = {}) {
  const chinese = options.chinese === true

  return (tree: Root) => {
    const walk = (node: Root | Element): void => {
      for (const child of node.children) {
        if (!isElement(child)) continue
        walk(child)
        if (child.tagName !== 'blockquote') continue

        const firstIndex = child.children.findIndex((item) => !isWhitespaceText(item))
        if (firstIndex === -1) continue
        const firstParagraph = child.children[firstIndex]
        if (!isElement(firstParagraph) || firstParagraph.tagName !== 'p') continue

        const firstContentIndex = firstParagraph.children.findIndex(
          (item) => !isWhitespaceText(item)
        )
        if (firstContentIndex === -1) continue
        const firstText = firstParagraph.children[firstContentIndex]
        if (firstText.type !== 'text') continue

        const matched = MARKER.exec(firstText.value.replace(/^[ \t]+/, ''))
        if (!matched) continue

        const type = matched[1].toLowerCase() as CalloutType
        const customTitle = matched[2]?.trim()
        const remainder = matched[3] ?? ''
        const title = customTitle || (chinese ? LABELS[type].zh : LABELS[type].en)

        const trailingChildren = firstParagraph.children.slice(firstContentIndex + 1)
        const bodyInline: ElementContent[] = []
        if (remainder) bodyInline.push({ type: 'text', value: remainder })
        bodyInline.push(...trailingChildren)
        const cleanedInline = stripLeadingBreak(bodyInline)

        const bodyBlocks: ElementContent[] = []
        if (cleanedInline.some((item) => item.type !== 'text' || item.value.trim())) {
          bodyBlocks.push({
            type: 'element',
            tagName: 'p',
            properties: {},
            children: cleanedInline
          })
        }
        for (const extra of child.children.slice(firstIndex + 1)) {
          if (!isWhitespaceText(extra)) bodyBlocks.push(extra)
        }

        const header: Element = {
          type: 'element',
          tagName: 'p',
          properties: { className: ['callout-title'] },
          children: [
            {
              type: 'element',
              tagName: 'span',
              properties: { className: ['callout-icon'], ariaHidden: 'true' },
              children: []
            },
            {
              type: 'element',
              tagName: 'span',
              properties: {},
              children: [{ type: 'text', value: title }]
            }
          ]
        }

        child.tagName = 'aside'
        child.properties = {
          ...child.properties,
          className: ['callout', `callout-${type}`],
          'data-callout': type
        }
        child.children = [header, ...bodyBlocks]
      }
    }

    walk(tree)
  }
}
