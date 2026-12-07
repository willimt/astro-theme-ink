import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { buildVisualComparison } from '../scripts/theme-sync-visual.mjs'

const sync = new URL('../scripts/theme-sync.mjs', import.meta.url)
function put(root, name, value) {
  const file = path.join(root, name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, value)
}

function fixture(t) {
  const temp = fs.realpathSync(os.tmpdir())
  const root = fs.mkdtempSync(path.join(temp, 'ink-visual-test-'))
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(root)), temp)
    fs.rmSync(root, { recursive: true, force: true })
  })
  const source = path.join(root, 'source')
  const target = path.join(root, 'target')
  for (const dir of [source, target]) {
    execFileSync('git', ['init', '-q', dir])
    put(dir, '.gitignore', 'node_modules/\ndist/\n.env.production.local\n')
    put(dir, 'package.json', '{"name":"astro-theme-ink","type":"module"}')
    put(dir, 'src/components/PostCard.astro', 'before')
    if (dir === source) put(dir, 'scripts/theme-sync.mjs', fs.readFileSync(sync))
    execFileSync('git', ['add', '.'], { cwd: dir })
    execFileSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=t@example.com', 'commit', '-qm', 'init'],
      { cwd: dir }
    )
  }
  execFileSync(process.execPath, [
    path.join(source, 'scripts/theme-sync.mjs'),
    '--source',
    source,
    '--target',
    target,
    '--init',
    '--apply'
  ])
  put(source, 'src/components/PostCard.astro', 'after')
  put(target, 'src/content/blog/custom.md', 'local uncommitted post')
  put(target, '.env.production.local', 'site-specific')
  put(target, 'dist/index.html', 'live build')
  put(target, 'node_modules/astro/package.json', '{"type":"module","bin":{"astro":"./cli.mjs"}}')
  put(
    target,
    'node_modules/astro/cli.mjs',
    `
    import fs from 'node:fs'
    const text = path => fs.readFileSync(path, 'utf8')
    fs.mkdirSync('dist/blog/嵌套/demo', { recursive:true })
    fs.mkdirSync('node_modules/.astro', { recursive:true })
    fs.writeFileSync('node_modules/.astro/local-cache', 'build cache')
    fs.writeFileSync('dist/index.html', [text('src/components/PostCard.astro'), text('src/content/blog/custom.md'), text('.env.production.local'), process.env.BASE_PATH].join(' | '))
    for (const slug of ['嵌套/demo', 'beta', 'alpha']) {
      fs.mkdirSync('dist/blog/' + slug, {recursive:true})
      fs.writeFileSync('dist/blog/' + slug + '/index.html', 'article')
    }
    fs.writeFileSync('dist/search-index.json', JSON.stringify([
      {slug:'beta',title:'Beta',date:'2025-01-01'},
      {slug:'嵌套/demo',title:'Nested demo',date:'2026-01-01'},
      {slug:'alpha',title:'Alpha',date:'2025-01-01'},
      {slug:'alpha',title:'Alpha',date:'2025-01-01'},
      {slug:'missing',title:'No built page',date:'2027-01-01'}
    ]))
  `
  )
  return { source, target }
}

test('visual comparison builds the same working copy before and after applying the sync in isolation', async (t) => {
  const opts = fixture(t)
  const state = fs.readFileSync(path.join(opts.target, '.theme-sync.json'))
  const result = await buildVisualComparison({
    ...opts,
    beforeBase: '/v/before',
    afterBase: '/v/after'
  })
  t.after(result.cleanup)
  assert.deepEqual(
    fs.readdirSync(path.dirname(result.beforeDir)).sort(),
    ['after-site', 'before-site'],
    'only the deployable sites survive the build'
  )
  for (const side of ['before', 'after']) {
    assert.equal(
      fs.readFileSync(path.join(result[side + 'Dir'], 'index.html'), 'utf8'),
      `${side} | local uncommitted post | site-specific | /v/${side}`
    )
  }
  assert.deepEqual(result.articles, [
    { path: '/blog/%E5%B5%8C%E5%A5%97/demo/', title: 'Nested demo' },
    { path: '/blog/alpha/', title: 'Alpha' },
    { path: '/blog/beta/', title: 'Beta' }
  ])
  assert.deepEqual(fs.readFileSync(path.join(opts.target, '.theme-sync.json')), state)
  assert.equal(fs.readFileSync(path.join(opts.target, 'dist/index.html'), 'utf8'), 'live build')
  assert.equal(fs.existsSync(path.join(opts.target, 'node_modules/.astro')), false)
  await result.cleanup()
  assert.equal(fs.existsSync(result.beforeDir), false)
  assert.ok(fs.existsSync(path.join(opts.target, 'node_modules/astro/cli.mjs')))
})

test('an older build lists common public articles by RSS publication date', async (t) => {
  const opts = fixture(t)
  fs.appendFileSync(
    path.join(opts.target, 'node_modules/astro/cli.mjs'),
    `
    const base = process.env.BASE_PATH
    fs.mkdirSync('dist/blog/draft', {recursive: true})
    fs.writeFileSync('dist/blog/draft/index.html', 'direct URL only')
    if (base.endsWith('/before')) {
      fs.unlinkSync('dist/search-index.json')
      const href = 'https://example.org' + base + '/blog/%E5%B5%8C%E5%A5%97/demo/'
      fs.writeFileSync('dist/rss.xml','<rss><channel>' +
        '<item><title>Demo &amp; notes</title><link>'+href+'</link><pubDate>Mon, 05 May 2025 00:00:00 GMT</pubDate></item>' +
        '<item><title>Beta</title><link>https://example.org'+base+'/blog/beta/</link><pubDate>Fri, 22 Aug 2025 00:00:00 GMT</pubDate></item>' +
        '<item><title>Old only</title><link>https://example.org'+base+'/blog/alpha/</link></item>' +
        '</channel></rss>')
    } else {
      fs.writeFileSync('dist/search-index.json',JSON.stringify([{slug:'draft',title:'Hidden in old build',date:'2030'}, {slug:'嵌套/demo',title:'Nested demo',date:'2025'}, {slug:'beta',title:'Beta'}]))
    }
  `
  )
  const result = await buildVisualComparison({
    ...opts,
    beforeBase: '/v/before',
    afterBase: '/v/after'
  })
  try {
    assert.deepEqual(result.articles, [
      { path: '/blog/beta/', title: 'Beta' },
      { path: '/blog/%E5%B5%8C%E5%A5%97/demo/', title: 'Demo & notes' }
    ])
  } finally {
    await result.cleanup()
  }
})

test('an article with no public index on one side stays out of the comparison', async (t) => {
  const opts = fixture(t)
  fs.appendFileSync(
    path.join(opts.target, 'node_modules/astro/cli.mjs'),
    "\nif (process.env.BASE_PATH === '/before') fs.unlinkSync('dist/search-index.json')"
  )
  const result = await buildVisualComparison({
    ...opts,
    beforeBase: '/before',
    afterBase: '/after'
  })
  t.after(result.cleanup)
  assert.deepEqual(result.articles, [])
})

test('visual comparison honors unresolved merge conflicts and leaves the blog untouched', async (t) => {
  const opts = fixture(t)
  put(opts.target, 'src/components/PostCard.astro', 'custom conflicting change')
  await assert.rejects(buildVisualComparison(opts), /CONFLICT src\/components\/PostCard.astro/)
  assert.equal(
    fs.readFileSync(path.join(opts.target, 'src/components/PostCard.astro'), 'utf8'),
    'custom conflicting change'
  )
  assert.equal(fs.readFileSync(path.join(opts.target, 'dist/index.html'), 'utf8'), 'live build')
})

test('cancelling an active build releases its job and removes both temporary trees', async (t) => {
  const opts = fixture(t)
  const ready = path.join(path.dirname(opts.target), 'build-started')
  put(
    opts.target,
    'node_modules/astro/cli.mjs',
    `
    import fs from 'node:fs'
    fs.writeFileSync(${JSON.stringify(ready)}, process.cwd())
    setTimeout(() => {}, 30_000)
  `
  )
  const stop = new AbortController()
  const cancelled = assert.rejects(
    buildVisualComparison({ ...opts, signal: stop.signal }),
    /aborted/
  )
  try {
    await assert.rejects(buildVisualComparison(opts), /正在生成外观对比/)
    for (let i = 0; i < 200 && !fs.existsSync(ready); i++) await delay(50)
    assert.ok(fs.existsSync(ready), 'the Astro build has started')
  } finally {
    stop.abort()
    await cancelled
  }
  const workspace = path.dirname(fs.readFileSync(ready, 'utf8'))
  assert.equal(fs.existsSync(workspace), false)
  assert.equal(fs.readFileSync(path.join(opts.target, 'dist/index.html'), 'utf8'), 'live build')
})

test('visual comparison applies acceptLocal and acceptTheme choices in isolation without modifying the blog', async (t) => {
  const opts = fixture(t)
  put(opts.target, 'src/components/PostCard.astro', 'local custom')
  const result = await buildVisualComparison({
    ...opts,
    acceptTheme: ['src/components/PostCard.astro'],
    beforeBase: '/v/before',
    afterBase: '/v/after'
  })
  t.after(result.cleanup)
  assert.equal(
    fs.readFileSync(path.join(result.beforeDir, 'index.html'), 'utf8'),
    'local custom | local uncommitted post | site-specific | /v/before'
  )
  assert.equal(
    fs.readFileSync(path.join(result.afterDir, 'index.html'), 'utf8'),
    'after | local uncommitted post | site-specific | /v/after'
  )
  assert.equal(
    fs.readFileSync(path.join(opts.target, 'src/components/PostCard.astro'), 'utf8'),
    'local custom'
  )

  const keepLocal = await buildVisualComparison({
    ...opts,
    acceptLocal: ['src/components/PostCard.astro'],
    beforeBase: '/v/before',
    afterBase: '/v/after'
  })
  t.after(keepLocal.cleanup)
  assert.equal(
    fs.readFileSync(path.join(keepLocal.afterDir, 'index.html'), 'utf8'),
    'local custom | local uncommitted post | site-specific | /v/after'
  )
})
