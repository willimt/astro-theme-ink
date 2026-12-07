import { existsSync, readFileSync } from 'node:fs'
import type { Root, RootContent } from 'hast'

type Dimensions = Record<string, [number, number]>

export function readImageDimensions(file: URL): Dimensions {
  if (!existsSync(file)) return {}
  const dimensions = JSON.parse(readFileSync(file, 'utf8'))
  if (!dimensions || typeof dimensions !== 'object' || Array.isArray(dimensions)) {
    throw new Error('image-dimensions.json must contain an object keyed by image URL')
  }
  for (const [src, size] of Object.entries(dimensions)) {
    if (
      !Array.isArray(size) ||
      size.length !== 2 ||
      !size.every((n) => Number.isSafeInteger(n) && n > 0)
    ) {
      throw new Error(`Invalid [width, height] for ${src} in image-dimensions.json`)
    }
  }
  return dimensions
}

/** Reserve space for known images while keeping Markdown builds offline. */
export default function rehypeImageAttributes(dimensions: Dimensions = {}) {
  return (tree: Root) => {
    const walk = (node: Root | RootContent): void => {
      if (node.type === 'element' && node.tagName === 'img') {
        const attrs = node.properties
        attrs.loading ??= 'lazy'
        attrs.decoding ??= 'async'
        const size =
          typeof attrs.src === 'string' && Object.hasOwn(dimensions, attrs.src)
            ? dimensions[attrs.src]
            : undefined
        if (size && attrs.width == null && attrs.height == null) {
          attrs.width = size[0]
          attrs.height = size[1]
        }
      }
      if ('children' in node) node.children.forEach(walk)
    }
    walk(tree)
  }
}
