import fs from 'node:fs/promises'
import { constants } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile, spawn } from 'node:child_process'
import { isDeepStrictEqual, promisify } from 'node:util'

const exec = promisify(execFile)
const tempPrefix = 'ink-visual-'
let building = false

function inside(root, file) {
  const relative = path.relative(root, file)
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)
}

async function git(cwd, args, signal) {
  const { stdout } = await exec('git', args, {
    cwd,
    signal,
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024
  })
  return stdout
}

async function readOptional(file) {
  try {
    return await fs.readFile(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

async function copyWorkingTree(target, before, after, signal) {
  const listing = await git(
    target,
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    signal
  )
  const names = new Set(listing.split('\0').filter(Boolean))
  // These ignored files can supply Astro/Vite configuration for the local production build.
  for (const file of ['.env', '.env.local', '.env.production', '.env.production.local'])
    names.add(file)
  for (const name of names) {
    signal?.throwIfAborted()
    if (name.split('/').some((part) => ['.git', 'node_modules', 'dist', '.astro'].includes(part)))
      continue
    const original = path.resolve(target, name)
    let real
    try {
      real = await fs.realpath(original)
    } catch (error) {
      if (error.code === 'ENOENT') continue // locally deleted tracked file or optional .env
      throw error
    }
    if (!inside(target, original) || !inside(target, real) || !(await fs.stat(real)).isFile()) {
      throw new Error(`无法复制博客工作区文件：${name}`)
    }
    const a = path.join(before, name)
    const b = path.join(after, name)
    await fs.mkdir(path.dirname(a), { recursive: true })
    await fs.mkdir(path.dirname(b), { recursive: true })
    await fs.copyFile(real, a, constants.COPYFILE_FICLONE)
    await fs.copyFile(a, b, constants.COPYFILE_FICLONE)
  }
}

async function dependencies(root) {
  const { dependencies, devDependencies, optionalDependencies, overrides, pnpm, packageManager } =
    JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'))
  return {
    dependencies,
    devDependencies,
    optionalDependencies,
    overrides,
    pnpm,
    packageManager,
    lock: await readOptional(path.join(root, 'pnpm-lock.yaml'))
  }
}

async function linkPackages(installed, project) {
  // Link installed packages individually. Astro, Vite and UnoCSS write caches beside them.
  // A junction for the entire node_modules directory would write those caches into the blog.
  const directory = path.join(installed, 'node_modules')
  const dest = path.join(project, 'node_modules')
  await fs.mkdir(dest)
  let entries
  try {
    entries = await fs.readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    throw new Error(`请先在 ${installed} 安装项目依赖，再生成外观对比。`)
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || (!entry.isDirectory() && !entry.isSymbolicLink())) continue
    const real = await fs.realpath(path.join(directory, entry.name))
    await fs.symlink(
      real,
      path.join(dest, entry.name),
      process.platform === 'win32' ? 'junction' : 'dir'
    )
  }
}

function run(command, args, cwd, env, signal) {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let tail = ''
    const append = (chunk) => {
      tail = (tail + chunk).slice(-8000)
    }
    child.stdout.setEncoding('utf8').on('data', append)
    child.stderr.setEncoding('utf8').on('data', append)
    const stop = () => child.kill()
    signal?.addEventListener('abort', stop, { once: true })
    let failure
    child.once('error', (error) => {
      failure = error
    })
    child.once('close', (code) => {
      signal?.removeEventListener('abort', stop)
      if (signal?.aborted) reject(signal.reason)
      else if (failure || code !== 0) reject(failure ?? new Error(tail.trim() || `退出码 ${code}`))
      else resolve()
    })
  })
}

async function build(project, installed, base, signal) {
  await linkPackages(installed, project)
  const astro = path.join(project, 'node_modules', 'astro')
  const manifest = await readOptional(path.join(astro, 'package.json'))
  if (!manifest) throw new Error(`在 ${installed} 的已安装依赖中找不到 Astro。`)
  const bin = JSON.parse(manifest).bin
  const entry = path.join(astro, typeof bin === 'string' ? bin : bin.astro)
  const dist = path.join(project, 'dist')
  await run(
    process.execPath,
    [entry, 'build', '--outDir', dist, '--base', base || '/'],
    project,
    { ...process.env, BASE_PATH: base, ASTRO_TELEMETRY_DISABLED: '1' },
    signal
  )
  if (!(await fs.stat(path.join(dist, 'index.html'))).isFile()) throw new Error('构建缺少首页。')
  return dist
}

function xmlText(value) {
  const text = value.trim()
  if (text.startsWith('<![CDATA[') && text.endsWith(']]>')) return text.slice(9, -3)
  return text.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi, (entity, code) => {
    if (code.startsWith('#')) {
      const number =
        code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1))
      return number <= 0x10ffff ? String.fromCodePoint(number) : entity
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[code] ?? entity
  })
}

async function publishedArticles(dir, base) {
  const index = await readOptional(path.join(dir, 'search-index.json'))
  if (index) return JSON.parse(index)
  // Earlier releases also publish the canonical article links in their static RSS feed.
  const feed = await readOptional(path.join(dir, 'rss.xml'))
  if (!feed) return []
  const posts = []
  const prefix = base.replace(/\/$/, '') + '/blog/'
  for (const [, item] of feed.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/g)) {
    const link = item.match(/<link>([\s\S]*?)<\/link>/)?.[1]
    const title = item.match(/<title>([\s\S]*?)<\/title>/)?.[1]
    if (!link || !title) continue
    const url = URL.parse(xmlText(link))
    if (!url || !url.pathname.startsWith(prefix)) continue
    const date = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1]
    const slug = decodeURIComponent(url.pathname.slice(prefix.length)).replace(/\/$/, '')
    posts.push({ slug, title: xmlText(title), date: date && xmlText(date) })
  }
  return posts
}

async function commonArticles(before, after, beforeBase, afterBase) {
  const [current, updated] = await Promise.all([
    publishedArticles(before, beforeBase),
    publishedArticles(after, afterBase)
  ])
  const published = new Map(updated.map((post) => [post.slug, post]))
  const pages = []
  for (const { slug, title, date } of current) {
    const next = published.get(slug)
    if (!next || typeof slug !== 'string') continue
    published.delete(slug)
    const parts = slug.split('/')
    if (parts.some((part) => !part || part === '.' || part === '..' || /[\\:\x00]/.test(part)))
      continue
    const file = path.join('blog', ...parts, 'index.html')
    const both = await Promise.all(
      [before, after].map((root) => fs.stat(path.join(root, file)).catch(() => null))
    )
    if (both.every((stat) => stat?.isFile())) {
      const timestamp = Date.parse(date ?? next.date)
      pages.push({
        path: '/blog/' + parts.map(encodeURIComponent).join('/') + '/',
        title: String(title),
        timestamp: Number.isFinite(timestamp) ? timestamp : -Infinity
      })
    }
  }
  pages.sort((a, b) => b.timestamp - a.timestamp || a.path.localeCompare(b.path, 'en'))
  return pages.map(({ path, title }) => ({ path, title }))
}

async function removeTemporaryDirectory(parent, dir) {
  const resolved = await fs.realpath(dir).catch((error) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (resolved === null) return
  if (path.relative(dir, resolved) || path.dirname(resolved) !== parent) {
    throw new Error('无效的临时预览目录。')
  }
  // fs.rm uses lstat for links and junctions, including the package links we created.
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 })
}

/** Build the two static sites. The caller owns cleanup after a successful hand-off. */
export async function buildVisualComparison({
  source,
  target,
  init = false,
  acceptLocal = [],
  acceptTheme = [],
  beforeBase = '',
  afterBase = '',
  signal
}) {
  if (building) throw new Error('正在生成外观对比，请等待本次构建完成。')
  building = true
  let cleanup
  try {
    signal?.throwIfAborted()
    ;[source, target] = await Promise.all([source, target].map((dir) => fs.realpath(dir)))
    if (inside(source, target) || inside(target, source))
      throw new Error('主题与博客必须是独立仓库。')
    for (const dir of [source, target]) {
      const root = (await git(dir, ['rev-parse', '--show-toplevel'], signal)).trim()
      if (path.relative(await fs.realpath(root), dir)) throw new Error(`请选择仓库根目录：${dir}`)
    }
    const temp = await fs.realpath(os.tmpdir())
    const workspace = await fs.mkdtemp(path.join(temp, tempPrefix))
    cleanup = () => removeTemporaryDirectory(temp, workspace)
    const before = path.join(workspace, 'before')
    const after = path.join(workspace, 'after')
    await copyWorkingTree(target, before, after, signal)
    await git(after, ['init', '-q'], signal)
    const args = [
      path.join(source, 'scripts', 'theme-sync.mjs'),
      '--source',
      source,
      '--target',
      after,
      '--allow-dirty',
      '--apply'
    ]
    if (init) args.push('--init')
    for (const name of acceptLocal) args.push('--accept-local', name)
    for (const name of acceptTheme) args.push('--accept-theme', name)
    await run(process.execPath, args, after, process.env, signal)

    const beforeDeps = await dependencies(before)
    const afterDeps = await dependencies(after)
    let installed = target
    if (!isDeepStrictEqual(beforeDeps, afterDeps)) {
      if (!isDeepStrictEqual(await dependencies(source), afterDeps)) {
        throw new Error('新版依赖与两个仓库的安装清单都不匹配，请先核对依赖版本。')
      }
      installed = source
    }
    // Retain only deployable files while the panel is open. Drop each private build tree
    // (including its .env files, local Git repository and package links) immediately.
    const buildSite = async (project, packages, base, name) => {
      const dist = await build(project, packages, base, signal)
      const destination = path.join(workspace, name)
      await fs.rename(dist, destination)
      await removeTemporaryDirectory(workspace, project)
      return destination
    }
    const beforeDir = await buildSite(before, target, beforeBase, 'before-site')
    const afterDir = await buildSite(after, installed, afterBase, 'after-site')
    const articles = await commonArticles(beforeDir, afterDir, beforeBase, afterBase)
    return { beforeDir, afterDir, home: '/', articles, cleanup }
  } catch (error) {
    await cleanup?.()
    throw error
  } finally {
    building = false
  }
}
