import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'

const panel = fileURLToPath(new URL('../scripts/theme-sync-panel.mjs', import.meta.url))
const sync = fileURLToPath(new URL('../scripts/theme-sync.mjs', import.meta.url))

function removeFixture(root) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const dest = path.join(root, entry.name)
    if (entry.isDirectory() && !fs.lstatSync(dest).isSymbolicLink()) removeFixture(dest)
    else {
      fs.chmodSync(dest, 0o666)
      fs.unlinkSync(dest)
    }
  }
  fs.rmdirSync(root)
}

function put(root, name, text) {
  const dest = path.join(root, name)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, text)
}

function waitForPanel(child) {
  return new Promise((resolve, reject) => {
    let output = ''
    const timeout = setTimeout(() => reject(new Error(`Panel did not start:\n${output}`)), 10000)
    child.stdout.on('data', (chunk) => {
      output += chunk
      const matched = output.match(/Theme sync panel: (http:\/\/127\.0\.0\.1:\d+)/)
      if (!matched) return
      clearTimeout(timeout)
      resolve(matched[1])
    })
    child.stderr.on('data', (chunk) => {
      output += chunk
    })
    child.once('error', (error) => {
      clearTimeout(timeout)
      reject(error)
    })
    child.once('exit', (code) => {
      clearTimeout(timeout)
      reject(new Error(`Panel exited early (${code}):\n${output}`))
    })
  })
}

async function panelFixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-panel-test-'))
  const source = path.join(root, 'theme')
  const target = path.join(root, 'blog')
  for (const dir of [source, target]) {
    fs.mkdirSync(dir)
    assert.equal(spawnSync('git', ['init', '-q', dir]).status, 0)
    put(dir, 'package.json', '{"name":"astro-theme-ink"}\n')
    put(dir, 'src/components/PostCard.astro', 'original\n')
  }
  fs.mkdirSync(path.join(source, 'scripts'), { recursive: true })
  fs.copyFileSync(sync, path.join(source, 'scripts/theme-sync.mjs'))
  for (const dir of [source, target]) {
    assert.equal(spawnSync('git', ['add', '.'], { cwd: dir }).status, 0)
    assert.equal(
      spawnSync(
        'git',
        ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'initial'],
        { cwd: dir }
      ).status,
      0
    )
  }

  const child = spawn(
    process.execPath,
    [panel, '--source', source, '--target', target, '--port', '0', '--no-open'],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
  )
  const exited = once(child, 'exit')
  t.after(async () => {
    if (child.exitCode === null) child.kill()
    await exited
    removeFixture(root)
  })

  const url = await waitForPanel(child)
  const page = await fetch(url)
    .then((response) => response.text())
    .catch((error) => {
      throw new Error(`Panel page request failed: ${error.message}; ${error.cause?.message ?? ''}`)
    })
  const token = page.match(/const token = "([a-f0-9]+)"/i)?.[1]
  assert.ok(token, 'the panel page includes a request token')
  const request = (payload) =>
    fetch(`${url}/api/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ink-sync-token': token },
      body: JSON.stringify(payload)
    })
  return { source, target, url, request }
}

test('local panel previews and applies a first sync with its page token', async (t) => {
  const { source, target, url, request } = await panelFixture(t)
  const body = { action: 'preview', source, target, init: true, allowDirty: false }
  const denied = await fetch(`${url}/api/sync`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
  assert.equal(denied.status, 403)

  const preview = await request(body)
  const previewData = await preview.json()
  assert.equal(preview.status, 200)
  assert.equal(previewData.ok, true)
  assert.match(previewData.log, /Preview only/)
  assert.equal(fs.existsSync(path.join(target, '.theme-sync.json')), false)

  const apply = await request({ ...body, action: 'apply' })
  const applyData = await apply.json()
  assert.equal(apply.status, 200)
  assert.equal(applyData.ok, true)
  assert.match(applyData.log, /Applied/)
  assert.equal(fs.existsSync(path.join(target, '.theme-sync.json')), true)
})

test('expand a reviewed file and compare both sides of a later conflict without writing', async (t) => {
  const { source, target, request } = await panelFixture(t)
  const name = 'src/components/PostCard.astro'
  const state = path.join(target, '.theme-sync.json')
  const body = { action: 'preview', source, target, init: true, allowDirty: true }
  const diff = (reviewId, file = name) => request({ action: 'diff', reviewId, name: file })
  put(target, name, '<script>博客</script>\n')
  const first = await (await request(body)).json()
  assert.equal(first.ok, false)
  assert.deepEqual(
    first.changes.find((c) => c.name === name),
    { kind: 'REVIEW', name }
  )
  assert.equal((await diff(first.reviewId, '../package.json')).status, 409)
  assert.equal((await diff(first.reviewId, 'package.json')).status, 409)
  const initial = await (await diff(first.reviewId)).json()
  assert.equal(initial.sections.length, 1)
  assert.match(initial.sections[0].text, /-original\n\+<script>博客<\/script>/)
  assert.equal(fs.existsSync(state), false)
  put(target, name, 'original\n')
  assert.equal((await request({ ...body, action: 'apply' })).status, 200)
  assert.equal((await diff(first.reviewId)).status, 409)

  const saved = fs.readFileSync(state, 'utf8')
  put(source, name, 'upstream revision\n')
  put(target, name, 'local customization\n')
  const next = await (await request({ ...body, init: false })).json()
  assert.deepEqual(
    next.changes.find((c) => c.name === name),
    { kind: 'CONFLICT', name }
  )
  const { sections } = await (await diff(next.reviewId)).json()
  assert.equal(sections.length, 2)
  assert.match(sections[0].text, /@@[^\n]*\n-original\n\+upstream revision/)
  assert.match(sections[1].text, /@@[^\n]*\n-original\n\+local customization/)
  assert.equal(fs.readFileSync(state, 'utf8'), saved)
  assert.equal(fs.readFileSync(path.join(target, name), 'utf8'), 'local customization\n')
})

test('visual comparison serves both snapshots from the reviewed options and expires on a new preview', async (t) => {
  const { source, target, url, request } = await panelFixture(t)
  const body = { source, target, init: false, allowDirty: true }
  const action = (action, fields) => request({ ...body, action, ...fields })
  assert.equal((await action('visual')).status, 409)
  assert.equal((await action('apply', { init: true })).status, 200)
  put(source, 'src/components/PostCard.astro', 'updated layout\n')
  // A tiny static builder lets this HTTP test exercise the real snapshot and sync pipeline.
  put(target, 'node_modules/astro/package.json', '{"name":"astro","bin":{"astro":"cli.mjs"}}')
  put(
    target,
    'node_modules/astro/cli.mjs',
    `
    import fs from 'node:fs'
    import path from 'node:path'
    const dir = process.argv[process.argv.indexOf('--outDir') + 1]
    const layout = fs.readFileSync('src/components/PostCard.astro', 'utf8')
    const article = path.join(dir, 'blog', '笔记')
    fs.mkdirSync(article, { recursive: true })
    const older = path.join(dir, 'blog', 'older')
    fs.mkdirSync(older, { recursive: true })
    fs.writeFileSync(path.join(dir, 'index.html'), '<title>Home</title>' + layout)
    fs.writeFileSync(path.join(dir, 'site.css'), 'body{color:#333}')
    fs.writeFileSync(path.join(article, 'index.html'), '<title>Notes</title>' + layout)
    fs.writeFileSync(path.join(older, 'index.html'), '<title>Older article</title>' + layout)
    fs.writeFileSync(path.join(dir, 'search-index.json'), JSON.stringify([
      { slug: 'older', title: 'Older article', date: '2025-01-01' },
      { slug: '笔记', title: '笔记', date: '2026-01-01' }
    ]))
  `
  )
  assert.equal((await action('preview')).status, 200)
  assert.equal((await action('visual', { allowDirty: false })).status, 409)
  const response = await action('visual')
  const result = await response.json()
  assert.equal(response.status, 200, result.message)
  assert.deepEqual(
    result.pages.map((p) => p.label),
    ['首页', '笔记', 'Older article']
  )
  for (const page of result.pages) {
    const before = await fetch(url + page.before)
    assert.equal(before.status, 200)
    const policy = before.headers.get('content-security-policy')
    assert.match(policy, /default-src 'none'/)
    assert.match(policy, /img-src [^;]*https:(?:\s|;)/)
    assert.match(await before.text(), /original/)
    assert.match(await (await fetch(url + page.after)).text(), /updated layout/)
  }
  const stylesheet = await fetch(url + result.pages[0].after + 'site.css')
  assert.match(stylesheet.headers.get('content-type'), /text\/css/)
  assert.equal(
    fs.readFileSync(path.join(target, 'src/components/PostCard.astro'), 'utf8'),
    'original\n'
  )
  assert.equal((await action('preview')).status, 200)
  assert.equal((await fetch(url + result.pages[0].after)).status, 404)
})

test('panel resolves REVIEW/CONFLICT choices in preview, visual comparison and apply', async (t) => {
  const { source, target, url, request } = await panelFixture(t)
  const body = { source, target, init: false, allowDirty: true }
  const action = (action, fields) => request({ ...body, action, ...fields })
  assert.equal((await action('apply', { init: true })).status, 200)

  put(source, 'src/components/PostCard.astro', 'theme updated\n')
  put(target, 'src/components/PostCard.astro', 'blog custom\n')
  put(target, 'node_modules/astro/package.json', '{"name":"astro","bin":{"astro":"cli.mjs"}}')
  put(
    target,
    'node_modules/astro/cli.mjs',
    `
    import fs from 'node:fs'
    import path from 'node:path'
    const dir = process.argv[process.argv.indexOf('--outDir') + 1]
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'index.html'), fs.readFileSync('src/components/PostCard.astro', 'utf8'))
  `
  )

  const conflict = await (await action('preview')).json()
  assert.equal(conflict.ok, false)
  assert.deepEqual(
    conflict.changes.find((c) => c.name === 'src/components/PostCard.astro'),
    { kind: 'CONFLICT', name: 'src/components/PostCard.astro' }
  )

  assert.equal(
    (
      await action('preview', {
        acceptLocal: ['src/components/PostCard.astro'],
        acceptTheme: ['src/components/PostCard.astro']
      })
    ).status,
    400
  )

  const resolved = await (
    await action('preview', { acceptTheme: ['src/components/PostCard.astro'] })
  ).json()
  assert.equal(resolved.ok, true)
  assert.deepEqual(
    resolved.changes.find((c) => c.name === 'src/components/PostCard.astro'),
    { kind: 'USE THEME (REVIEWED)', name: 'src/components/PostCard.astro' }
  )
  assert.equal(
    (
      await request({
        action: 'diff',
        reviewId: resolved.reviewId,
        name: 'src/components/PostCard.astro'
      })
    ).status,
    200
  )

  assert.equal((await action('visual')).status, 409)
  const visual = await (
    await action('visual', { acceptTheme: ['src/components/PostCard.astro'] })
  ).json()
  assert.equal(visual.ok, true)
  assert.match(await (await fetch(url + visual.pages[0].before)).text(), /blog custom/)
  assert.match(await (await fetch(url + visual.pages[0].after)).text(), /theme updated/)
  assert.equal(
    fs.readFileSync(path.join(target, 'src/components/PostCard.astro'), 'utf8'),
    'blog custom\n'
  )

  const applied = await action('apply', { acceptTheme: ['src/components/PostCard.astro'] })
  assert.equal(applied.status, 200)
  assert.equal(
    fs.readFileSync(path.join(target, 'src/components/PostCard.astro'), 'utf8'),
    'theme updated\n'
  )
})
