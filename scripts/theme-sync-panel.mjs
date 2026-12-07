import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { buildVisualComparison } from './theme-sync-visual.mjs'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const themeRoot = path.resolve(scriptDir, '..')
const host = '127.0.0.1'
const token = randomBytes(24).toString('hex')

function panelOptions(args) {
  const opts = {
    source: themeRoot,
    target: path.resolve(themeRoot, '..', 'Blog'),
    port: 4175,
    open: true
  }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--no-open') opts.open = false
    else if (['--source', '--target', '--port'].includes(arg)) {
      const value = args[++i]
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`)
      if (arg === '--source') opts.source = path.resolve(value)
      if (arg === '--target') opts.target = path.resolve(value)
      if (arg === '--port') {
        const port = Number(value)
        if (!Number.isInteger(port) || port < 0 || port > 65535)
          throw new Error('--port must be an integer from 0 to 65535')
        opts.port = port
      }
    } else if (arg === '--help') {
      console.log(
        'Theme sync panel: pnpm theme:sync:ui [--source <theme-directory>] [--target <blog-directory>] [--port <port>] [--no-open]\n' +
          'Starts a local-only browser panel. The panel previews by default and asks before applying.'
      )
      process.exit(0)
    } else throw new Error(`Unknown argument: ${arg}`)
  }
  return opts
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

// The embedded document is deliberately kept as authored; formatting its
// visible copy inside this JavaScript template would alter the rendered panel.
// prettier-ignore
function page(defaults) {
  const source = escapeHtml(defaults.source)
  const target = escapeHtml(defaults.target)
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>ink · 主题同步</title>
    <style>
      :root { color-scheme: light dark; font-family: Inter, "Noto Sans SC", system-ui, sans-serif; }
      * { box-sizing: border-box; }
      body { margin: 0; min-width: 20rem; background: #f8f7f3; color: #252522; }
      main { width: min(62rem, calc(100% - 2rem)); margin: 0 auto; padding: 3.5rem 0 4rem; }
      h1, h2 { font-family: Georgia, "Noto Serif SC", serif; font-weight: 600; }
      h1 { margin: 0; font-size: clamp(2rem, 5vw, 3rem); letter-spacing: -0.035em; }
      h2 { margin: 0; font-size: 1.25rem; }
      p { color: #67655f; line-height: 1.7; }
      .eyebrow { margin: 0 0 .75rem; color: #9a5b38; font-size: .78rem; font-weight: 700; letter-spacing: .13em; text-transform: uppercase; }
      .panel { margin-top: 2rem; padding: 1.35rem; border: 1px solid #dfddd5; border-radius: .8rem; background: rgb(255 255 255 / .78); box-shadow: 0 1rem 3rem rgb(45 40 30 / .06); }
      .fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
      label { display: grid; gap: .45rem; color: #484641; font-size: .86rem; font-weight: 600; }
      input[type="text"] { width: 100%; min-width: 0; padding: .7rem .8rem; border: 1px solid #cbc8be; border-radius: .5rem; background: #fffefa; color: inherit; font: inherit; }
      input[type="text"]:focus { outline: 2px solid #b77750; outline-offset: 2px; }
      .checks { display: flex; flex-wrap: wrap; gap: 1rem; margin-top: 1rem; }
      .checks label { display: flex; align-items: center; gap: .45rem; font-weight: 400; }
      .actions { display: flex; flex-wrap: wrap; gap: .7rem; margin-top: 1.25rem; }
      button { appearance: none; min-height: 2.55rem; border: 1px solid #b77750; border-radius: .5rem; padding: .55rem .9rem; background: transparent; color: #864325; cursor: pointer; font: inherit; font-weight: 650; }
      button.primary { background: #9a5b38; color: #fff; }
      button:hover:not(:disabled) { filter: brightness(.95); }
      button:focus-visible { outline: 2px solid #9a5b38; outline-offset: 3px; }
      button:disabled { cursor: wait; opacity: .55; }
      .notice { margin: 1rem 0 0; min-height: 1.5rem; color: #67655f; font-size: .92rem; }
      .notice.error { color: #a33c2d; white-space: pre-wrap; overflow-wrap: anywhere; }
      .notice.ok { color: #496b48; }
      .result { display: none; margin-top: 1.5rem; border-top: 1px solid #e4e1da; padding-top: 1.25rem; }
      .summary { display: flex; flex-wrap: wrap; gap: .5rem; margin: .75rem 0; }
      .badge { border: 1px solid #d5d1c6; border-radius: 999px; padding: .22rem .55rem; color: #5f5b53; font-size: .78rem; }
      .changes { display: grid; gap: .4rem; margin-top: 1rem; }
      .change { display: grid; grid-template-columns: 5.5rem 1fr; gap: .75rem; align-items: baseline; padding: .55rem .7rem; border-radius: .4rem; background: #f5f3ed; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: .8rem; }
      .change strong { color: #9a5b38; font-size: .72rem; letter-spacing: .04em; }
      .decision-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .6rem; margin-top: .85rem; padding: .6rem .75rem; border: 1px dashed #cbc8be; border-radius: .45rem; font-size: .84rem; color: #5f5b53; }
      .decision-reset { min-height: 1.9rem; padding: .2rem .65rem; font-size: .8rem; font-weight: 600; }
      details .change { display: flex; flex-wrap: wrap; align-items: center; gap: .55rem .75rem; cursor: pointer; overflow-wrap: anywhere; }
      details .change strong { margin-inline-end: 0; }
      details .change .change-name { flex: 1 1 12rem; min-width: 0; }
      .decision-select { min-height: 2rem; padding: .2rem .5rem; border: 1px solid #cbc8be; border-radius: .4rem; background: #fffefa; color: inherit; font-family: inherit; font-size: .78rem; }
      .file-diff { min-width: 0; padding: 0 .7rem .7rem; }
      .file-diff h3 { margin: 1rem 0 .35rem; font-size: .88rem; }
      .file-diff pre { margin: 0; white-space: pre; }
      .diff-add { color: #c1d6af; }
      .diff-remove { color: #efbcaa; }
      pre { max-height: 18rem; overflow: auto; margin: 1rem 0 0; padding: 1rem; border-radius: .5rem; background: #292825; color: #dedbd2; font: .78rem/1.6 ui-monospace, SFMono-Regular, Consolas, monospace; white-space: pre-wrap; }
      .hint { margin-top: 2rem; font-size: .85rem; }
      .visual-panel { width: min(102rem, calc(100vw - 2rem)); margin-inline-start: calc((100% - min(102rem, 100vw - 2rem)) / 2); }
      .visual-tools { display: flex; align-items: end; flex-wrap: wrap; gap: .75rem 1rem; margin: 1rem 0; }
      .visual-tools label { min-width: 6rem; max-width: 100%; }
      .visual-tools select { min-width: 0; max-width: 100%; min-height: 2.35rem; padding: .3rem .5rem; color: inherit; font: inherit; background: transparent; border: 1px solid #96938a; border-radius: .4rem; }
      .visual-pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
      .visual-pair[data-side="before"], .visual-pair[data-side="after"] { grid-template-columns: minmax(0, 1fr); }
      .visual-pair[data-side="before"] [data-sample="after"], .visual-pair[data-side="after"] [data-sample="before"] { display: none; }
      .visual-pair figure { min-width: 0; margin: 0; }
      .visual-pair figcaption { margin-bottom: .4rem; font-size: .85rem; font-weight: 600; }
      .visual-screen { position: relative; width: 100%; max-width: var(--frame-width); aspect-ratio: var(--frame-ratio); overflow: hidden; outline: 1px solid #96938a; border-radius: .35rem; background: #f8f7f3; }
      .visual-screen iframe { position: absolute; inset: 0 auto auto 0; display: block; border: 0; transform-origin: top left; }
      @media (max-width: 42rem) { .visual-panel { width: 100%; margin-inline: 0; } .visual-tools { gap: .6rem; } }
      code { border-radius: .25rem; background: #ece9e0; padding: .12rem .28rem; color: #514d45; }
      @media (prefers-color-scheme: dark) { body { background: #1d1d1b; color: #e9e6dc; } p, .notice { color: #b9b5aa; } .panel { border-color: #42413b; background: #262522; box-shadow: none; } label { color: #dedbd2; } input[type="text"], .decision-select { border-color: #5c5a51; background: #1c1c1a; color: #efede5; } .result { border-color: #42413b; } .badge { border-color: #59574f; color: #c7c3b9; } .change { background: #30302c; } .decision-bar { border-color: #59574f; color: #c7c3b9; } code { background: #373630; color: #e5e1d7; } }
      @media (max-width: 42rem) { main { width: min(100% - 1.25rem, 62rem); padding-top: 2rem; } .fields { grid-template-columns: 1fr; } .change { grid-template-columns: 1fr; gap: .2rem; } }
    </style>
  </head>
  <body>
    <main>
      <p class="eyebrow">astro-theme-ink · local only</p>
      <h1>主题同步面板</h1>
      <p>先预览主题与博客之间的差异；确认文件列表后，再应用。面板只监听本机，不会提交、推送或部署。</p>
      <form class="panel" id="sync-form">
        <div class="fields">
          <label>主题目录<input id="source" type="text" value="${source}" spellcheck="false" /></label>
          <label>博客目录<input id="target" type="text" value="${target}" spellcheck="false" /></label>
        </div>
        <div class="checks">
          <label><input id="init" type="checkbox" /> 首次接入（没有 <code>.theme-sync.json</code> 时使用）</label>
          <label><input id="allow-dirty" type="checkbox" /> 允许博客存在未提交变更</label>
        </div>
        <div class="actions">
          <button id="preview" type="submit" class="primary">预览同步</button>
          <button id="visual-build" type="button" disabled>生成外观对比</button>
          <button id="apply" type="button">应用已预览的变更</button>
        </div>
        <p id="notice" class="notice" aria-live="polite">预览不会写入任何文件。</p>
        <section id="result" class="result" aria-live="polite">
          <h2>本次结果</h2>
          <div id="summary" class="summary"></div>
          <div id="changes" class="changes"></div>
          <pre id="log"></pre>
        </section>
      </form>
      <section class="panel visual-panel" id="visual-panel" aria-labelledby="visual-title" hidden>
        <h2 id="visual-title" tabindex="-1">升级前后外观</h2>
        <div class="visual-tools">
          <label>比较页面<select id="visual-page"></select></label>
          <label>预览尺寸<select id="visual-device"><option value="desktop">桌面 · 1440 × 900</option><option value="mobile">手机 · 390 × 844</option></select></label>
          <label>配色模式<select id="visual-mode"><option value="light">浅色</option><option value="dark">深色</option></select></label>
          <label>显示方式<select id="visual-side"><option value="both">并排对比</option><option value="before">只看当前</option><option value="after">只看更新后</option></select></label>
        </div>
        <div class="visual-pair" id="visual-pair">
          <figure data-sample="before"><figcaption>当前博客</figcaption><div class="visual-screen"><iframe title="当前博客的静态外观预览" sandbox="allow-same-origin" referrerpolicy="no-referrer"></iframe></div></figure>
          <figure data-sample="after"><figcaption>应用主题更新后</figcaption><div class="visual-screen"><iframe title="应用主题更新后的静态外观预览" sandbox="allow-same-origin" referrerpolicy="no-referrer"></iframe></div></figure>
        </div>
      </section>
      <p class="hint">出现 <code>REVIEW</code> 或 <code>CONFLICT</code> 时，可展开查看差异并直接在面板中选择保留博客版或采用主题版，选完后重新「预览同步」即可解锁「生成外观对比」和「应用已预览的变更」；也可以手工合入文件后选择保留博客版。CLI 说明见 <code>docs/theme-sync.md</code>。</p>
    </main>
    <script>
      const token = ${JSON.stringify(token)}
      const form = document.querySelector('#sync-form')
      const preview = document.querySelector('#preview')
      const apply = document.querySelector('#apply')
      const notice = document.querySelector('#notice')
      const result = document.querySelector('#result')
      const summary = document.querySelector('#summary')
      const changes = document.querySelector('#changes')
      const log = document.querySelector('#log')
      const buildVisual = document.querySelector('#visual-build')
      const visualPanel = document.querySelector('#visual-panel')
      const pair = document.querySelector('#visual-pair')
      const pageChoice = document.querySelector('#visual-page')
      const device = document.querySelector('#visual-device')
      const mode = document.querySelector('#visual-mode')
      const side = document.querySelector('#visual-side')
      const frames = [...pair.querySelectorAll('iframe')]
      const options = [...form.querySelectorAll('input')]
      let previewed = false
      let previewKey = ''
      let pages = []
      const decisions = new Map()
      const reviewedKinds = new Set(['REVIEW', 'CONFLICT', 'KEEP LOCAL (REVIEWED)', 'USE THEME (REVIEWED)'])
      const chosenFiles = (choice) => [...decisions.entries()].filter(([, v]) => v === choice).map(([name]) => name).sort()
      const payload = (action) => ({
        action,
        source: document.querySelector('#source').value,
        target: document.querySelector('#target').value,
        init: document.querySelector('#init').checked,
        allowDirty: document.querySelector('#allow-dirty').checked,
        acceptLocal: chosenFiles('local'),
        acceptTheme: chosenFiles('theme')
      })
      const setBusy = (busy) => {
        preview.disabled = busy
        apply.disabled = busy || !previewed
        buildVisual.disabled = busy || !previewed
        for (const input of options) input.disabled = busy
      }
      const clearVisual = () => {
        visualPanel.hidden = true
        pages = []
        pageChoice.replaceChildren()
        for (const frame of frames) frame.removeAttribute('src')
      }
      const compact = window.matchMedia('(max-width: 54rem)')
      if (compact.matches) device.value = 'mobile'
      let scrollFraction = 0
      const alignScroll = (frame) => {
        const scroller = frame.contentDocument?.scrollingElement
        if (!scroller || !frame.getClientRects().length) return
        const top = Math.max(0, scroller.scrollHeight - scroller.clientHeight) * scrollFraction
        if (Math.abs(scroller.scrollTop - top) > 1) scroller.scrollTo({ top, behavior: 'instant' })
      }
      const chooseLayout = () => {
        side.querySelector('[value="both"]').disabled = compact.matches
        if (compact.matches && side.value === 'both') side.value = 'after'
        pair.dataset.side = side.value
        frames.forEach(alignScroll)
      }
      compact.addEventListener('change', chooseLayout)
      side.addEventListener('change', chooseLayout)
      chooseLayout()
      const fitFrames = () => {
        const [width, height] = device.value === 'desktop' ? [1440, 900] : [390, 844]
        pair.style.setProperty('--frame-ratio', width + ' / ' + height)
        pair.style.setProperty('--frame-width', width + 'px')
        for (const frame of frames) {
          frame.style.width = width + 'px'
          frame.style.height = height + 'px'
          frame.style.transform = 'scale(' + frame.parentElement.getBoundingClientRect().width / width + ')'
        }
      }
      const resize = new ResizeObserver(fitFrames)
      frames.forEach((frame) => resize.observe(frame.parentElement))
      device.addEventListener('change', fitFrames)
      const setFrameTheme = (frame) => {
        const root = frame.contentDocument?.documentElement
        if (!root) return
        const palette = root.dataset.defaultPalette || 'ink'
        root.dataset.palette = palette
        root.dataset.theme = mode.value
        root.classList.toggle('dark', mode.value === 'dark')
        root.classList.toggle('fresh', palette === 'fresh')
        frame.style.colorScheme = mode.value
        root.style.colorScheme = mode.value
        root.style.backgroundColor = root.getAttribute('data-bg-' + palette + '-' + mode.value) || ''
      }
      mode.addEventListener('change', () => frames.forEach(setFrameTheme))
      for (const frame of frames) {
        frame.addEventListener('load', () => {
          if (!frame.hasAttribute('src')) return
          setFrameTheme(frame)
          const doc = frame.contentDocument
          // Keep scroll and text selection usable while the panel owns navigation.
          for (const event of ['click', 'auxclick', 'submit']) {
            doc?.addEventListener(event, (e) => e.preventDefault(), true)
          }
          alignScroll(frame)
          doc?.addEventListener('scroll', () => {
            const scroller = doc.scrollingElement
            if (!scroller || !frame.getClientRects().length) return
            const range = scroller.scrollHeight - scroller.clientHeight
            if (range <= 0 || Math.abs(scroller.scrollTop - scrollFraction * range) <= 1) return
            scrollFraction = Math.max(0, Math.min(1, scroller.scrollTop / range))
            frames.forEach((other) => { if (other !== frame) alignScroll(other) })
          }, { passive: true })
        })
      }
      const displayPage = () => {
        const page = pages[Number(pageChoice.value)]
        if (!page) return
        scrollFraction = 0
        for (const frame of frames) frame.src = page[frame.closest('figure').dataset.sample]
      }
      pageChoice.addEventListener('change', displayPage)
      buildVisual.addEventListener('click', async () => {
        if (!previewed || previewKey !== JSON.stringify(payload('preview'))) return
        clearVisual()
        setBusy(true)
        notice.className = 'notice'
        notice.textContent = '正在分别构建当前博客和更新后的副本…'
        try {
          const response = await fetch('/api/sync', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-ink-sync-token': token },
            body: JSON.stringify(payload('visual'))
          })
          const data = await response.json()
          if (!response.ok || !data.ok) throw new Error(data.message || '无法生成外观对比。')
          pages = data.pages
          pages.forEach((page, index) => pageChoice.add(new Option(page.label, String(index))))
          mode.value = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
          visualPanel.hidden = false
          fitFrames()
          displayPage()
          notice.className = 'notice ok'
          notice.textContent = '外观对比已生成，可切换页面和预览尺寸。'
          document.querySelector('#visual-title').focus()
        } catch (error) {
          clearVisual()
          notice.className = 'notice error'
          notice.textContent = '外观对比失败：' + error.message
        } finally { setBusy(false) }
      })
      options.forEach((input) => input.addEventListener('input', () => {
        if (input.id !== 'allow-dirty') decisions.clear()
        if (!previewed && result.style.display !== 'block') return
        previewed = false
        previewKey = ''
        clearVisual()
        result.style.display = 'none'
        setBusy(false)
        notice.className = 'notice'
        notice.textContent = '目录或选项已变更，请重新预览。'
      }))
      const show = (data) => {
        result.style.display = 'block'
        summary.replaceChildren()
        for (const [kind, count] of Object.entries(data.summary)) {
          const badge = document.createElement('span')
          badge.className = 'badge'
          badge.textContent = kind + ' ' + count
          summary.append(badge)
        }
        changes.replaceChildren()
        const reviewItems = data.changes.filter((item) => reviewedKinds.has(item.kind))
        const statusText = document.createElement('span')
        const resetBtn = document.createElement('button')
        resetBtn.type = 'button'
        resetBtn.className = 'decision-reset'
        resetBtn.textContent = '重置选择'
        const updateDecisionBar = () => {
          const pending = reviewItems.filter((item) => !decisions.has(item.name)).length
          statusText.textContent = pending
            ? '还有 ' + pending + ' 个文件待选择处理方式；选完后点击「预览同步」即可解锁对比与应用。'
            : '所有待核对文件已选定；点击「预览同步」确认后即可生成外观对比或应用。'
          resetBtn.hidden = decisions.size === 0
        }
        if (reviewItems.length > 0) {
          const bar = document.createElement('div')
          bar.className = 'decision-bar'
          updateDecisionBar()
          resetBtn.addEventListener('click', () => {
            decisions.clear()
            for (const select of changes.querySelectorAll('.decision-select')) select.value = ''
            previewed = false
            previewKey = ''
            clearVisual()
            setBusy(false)
            updateDecisionBar()
            notice.className = 'notice'
            notice.textContent = '已重置处理选择，请重新预览。'
          })
          bar.append(statusText, resetBtn)
          changes.append(bar)
        }
        for (const item of data.changes) {
          const isReviewItem = reviewedKinds.has(item.kind)
          const expandable = Boolean(data.reviewId && isReviewItem)
          const row = document.createElement(expandable ? 'summary' : 'div')
          row.className = 'change'
          const kind = document.createElement('strong')
          kind.textContent = item.kind
          const name = document.createElement('span')
          name.className = 'change-name'
          name.textContent = item.name
          row.append(kind, name)
          if (isReviewItem) {
            const select = document.createElement('select')
            select.className = 'decision-select'
            select.setAttribute('aria-label', '选择 ' + item.name + ' 的处理方式')
            for (const [val, label] of [
              ['', '待决定'],
              ['local', '保留博客版 (--accept-local)'],
              ['theme', '采用主题版 (--accept-theme)']
            ]) select.add(new Option(label, val))
            const initialChoice = decisions.get(item.name) ?? (item.kind === 'KEEP LOCAL (REVIEWED)' ? 'local' : item.kind === 'USE THEME (REVIEWED)' ? 'theme' : '')
            if (initialChoice) decisions.set(item.name, initialChoice)
            select.value = initialChoice
            select.addEventListener('click', (event) => event.stopPropagation())
            select.addEventListener('change', () => {
              if (select.value) decisions.set(item.name, select.value)
              else decisions.delete(item.name)
              previewed = false
              previewKey = ''
              clearVisual()
              setBusy(false)
              updateDecisionBar()
              const pending = reviewItems.filter((entry) => !decisions.has(entry.name)).length
              notice.className = 'notice'
              notice.textContent = pending
                ? '已更新选择，还有 ' + pending + ' 个文件待决定。'
                : '处理方式已全部选定，请点击「预览同步」解锁对比与应用。'
            })
            row.append(select)
          }
          if (expandable) {
            const details = document.createElement('details')
            const content = document.createElement('div')
            content.className = 'file-diff'
            content.setAttribute('aria-live', 'polite')
            let loading = false
            details.addEventListener('toggle', async () => {
              if (!details.open || loading) return
              loading = true
              content.textContent = '正在读取差异…'
              try {
                const response = await fetch('/api/sync', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json', 'x-ink-sync-token': token },
                  body: JSON.stringify({ action: 'diff', reviewId: data.reviewId, name: item.name })
                })
                const detail = await response.json()
                if (!response.ok) throw new Error(detail.message)
                content.replaceChildren()
                for (const section of detail.sections) {
                  const title = document.createElement('h3')
                  title.textContent = section.title
                  const patch = document.createElement('pre')
                  for (const line of section.text.split('\\n')) {
                    const span = document.createElement('span')
                    if (line.startsWith('+')) span.className = 'diff-add'
                    else if (line.startsWith('-')) span.className = 'diff-remove'
                    span.textContent = line + '\\n'
                    patch.append(span)
                  }
                  content.append(title, patch)
                }
              } catch (error) {
                loading = false
                content.textContent = '无法读取差异：' + error.message
              }
            })
            details.append(row, content)
            changes.append(details)
          } else changes.append(row)
        }
        if (reviewItems.length > 0) updateDecisionBar()
        log.textContent = data.log
      }
      const run = async (action) => {
        clearVisual()
        setBusy(true)
        notice.className = 'notice'
        notice.textContent = action === 'apply' ? '正在应用…' : '正在预览…'
        try {
          const response = await fetch('/api/sync', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-ink-sync-token': token },
            body: JSON.stringify(payload(action))
          })
          const data = await response.json()
          show(data)
          previewed = action === 'preview' && data.ok
          previewKey = previewed ? JSON.stringify(payload('preview')) : ''
          notice.className = data.ok ? 'notice ok' : 'notice error'
          notice.textContent = data.message
        } catch (error) {
          previewed = false
          notice.className = 'notice error'
          notice.textContent = '面板请求失败：' + error.message
        } finally { setBusy(false) }
      }
      form.addEventListener('submit', (event) => { event.preventDefault(); run('preview') })
      setBusy(false)
      apply.addEventListener('click', () => {
        if (!previewed || previewKey !== JSON.stringify(payload('preview'))) { notice.className = 'notice error'; notice.textContent = '目录或选项已变更，请重新预览。'; return }
        if (confirm('确认将预览中列出的主题变更写入博客目录？')) run('apply')
      })
    </script>
  </body>
</html>`
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = ''
    request.setEncoding('utf8')
    request.on('data', (chunk) => {
      body += chunk
      if (body.length > 64 * 1024) request.destroy(new Error('Request body is too large.'))
    })
    request.on('end', () => {
      try {
        resolve(JSON.parse(body || '{}'))
      } catch {
        reject(new Error('Invalid JSON request.'))
      }
    })
    request.on('error', reject)
  })
}

function response(reply, status, value) {
  reply.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  })
  reply.end(JSON.stringify(value))
}

function normalizeChoices(value, label) {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error(`Invalid ${label} list.`)
  const unique = new Set()
  for (const item of value) {
    if (typeof item !== 'string' || !item || item.includes('\0'))
      throw new Error(`Invalid ${label} entry.`)
    unique.add(item)
  }
  return [...unique].sort()
}

function requestOptions(input) {
  if (!input || typeof input !== 'object') throw new Error('Invalid request.')
  if (!['preview', 'apply', 'visual'].includes(input.action))
    throw new Error('Invalid sync action.')
  if (typeof input.source !== 'string' || typeof input.target !== 'string')
    throw new Error('Theme and blog directories are required.')
  if (input.source.includes('\0') || input.target.includes('\0'))
    throw new Error('Invalid directory.')
  const acceptLocal = normalizeChoices(input.acceptLocal, 'acceptLocal')
  const acceptTheme = normalizeChoices(input.acceptTheme, 'acceptTheme')
  const localSet = new Set(acceptLocal)
  for (const name of acceptTheme) {
    if (localSet.has(name))
      throw new Error(`File cannot be marked for both local and theme: ${name}`)
  }
  return {
    action: input.action,
    source: path.resolve(input.source),
    target: path.resolve(input.target),
    init: input.init === true,
    allowDirty: input.allowDirty === true,
    acceptLocal,
    acceptTheme
  }
}

function parseLog(log) {
  const changes = []
  const summary = {}
  for (const line of log.split(/\r?\n/)) {
    const matched = line.match(
      /^(UPDATE|ADD|DELETE|MERGE|REVIEW|CONFLICT|BASELINE|KEEP LOCAL \(REVIEWED\)|USE THEME \(REVIEWED\)) (.+)$/
    )
    if (!matched) continue
    const [, kind, name] = matched
    changes.push({ kind, name })
    summary[kind] = (summary[kind] ?? 0) + 1
  }
  return { changes, summary }
}

function runSync(opts) {
  return new Promise((resolve) => {
    const syncScript =
      opts.action === 'diff'
        ? path.join(scriptDir, 'theme-sync.mjs')
        : path.join(opts.source, 'scripts', 'theme-sync.mjs')
    if (!fs.existsSync(syncScript)) {
      resolve({ status: 1, log: `Theme sync script not found: ${syncScript}\n` })
      return
    }
    const args = [syncScript, '--source', opts.source, '--target', opts.target]
    if (opts.init) args.push('--init')
    if (opts.allowDirty) args.push('--allow-dirty')
    if (opts.action !== 'diff') {
      for (const name of opts.acceptLocal ?? []) args.push('--accept-local', name)
      for (const name of opts.acceptTheme ?? []) args.push('--accept-theme', name)
    }
    if (opts.action === 'apply') args.push('--apply')
    if (opts.action === 'diff') args.push('--diff', opts.name)
    const child = spawn(process.execPath, args, { cwd: opts.source, windowsHide: true })
    let log = ''
    let stdout = ''
    const append = (chunk) => {
      log += chunk
      if (log.length > 1024 * 1024) {
        child.kill()
        log += '\nOutput exceeded 1 MiB; sync stopped.\n'
      }
    }
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      if (opts.action === 'diff') stdout += chunk
      append(chunk)
    })
    child.stderr.setEncoding('utf8').on('data', append)
    child.on('error', (error) => resolve({ status: 1, log: `${log}${error.message}\n` }))
    child.on('close', (status) => resolve({ status: status ?? 1, log, stdout }))
  })
}

function openBrowser(url) {
  const command =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]]
  const child = spawn(command[0], command[1], {
    detached: true,
    stdio: 'ignore',
    ...(process.platform === 'win32' ? { windowsHide: true } : {})
  })
  child.unref()
}

const defaults = panelOptions(process.argv.slice(2))
let review
let previewKey
let comparison
let building
let busy = false

async function clearComparison() {
  const previous = comparison
  comparison = undefined
  await previous?.cleanup()
}

const assetTypes = new Map(
  Object.entries({
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.avif': 'image/avif',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf'
  })
)

async function serveComparison(request, reply) {
  const snapshot = comparison
  const match = /^\/visual\/([a-f0-9]+)\/(before|after)\/(.*)$/.exec(request.url.split('?')[0])
  if (!snapshot || !match || match[1] !== snapshot.id) return false
  const root = match[2] === 'before' ? snapshot.beforeDir : snapshot.afterDir
  try {
    const segments = decodeURIComponent(match[3]).split('/').filter(Boolean)
    if (segments.some((s) => s.startsWith('.') || /[\\:\x00-\x1f]/.test(s))) return false
    let file = path.join(root, ...segments)
    if ((await fs.promises.stat(file)).isDirectory()) file = path.join(file, 'index.html')
    const real = await fs.promises.realpath(file)
    const relative = path.relative(root, real)
    if (relative.startsWith('..') || path.isAbsolute(relative)) return false
    const ext = path.extname(real).toLowerCase()
    if (!assetTypes.has(ext)) return false
    if (ext === '.html' && !snapshot.documents.has(relative.split(path.sep).join('/'))) return false
    const content = await fs.promises.readFile(real)
    reply.writeHead(200, {
      'content-type': assetTypes.get(ext),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'x-dns-prefetch-control': 'off',
      'content-security-policy':
        "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; sandbox allow-same-origin"
    })
    reply.end(content)
    return true
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'ENAMETOOLONG'].includes(error.code) || error instanceof URIError)
      return false
    throw error
  }
}

const server = http.createServer(async (request, reply) => {
  // Reject DNS-rebinding requests: only the loopback host may use the panel.
  const hostHeader = request.headers.host || ''
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(hostHeader)) {
    reply.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' })
    reply.end('Forbidden')
    return
  }
  if (request.method === 'GET' && request.url === '/') {
    reply.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store'
    })
    reply.end(page(defaults))
    return
  }
  if (request.method === 'GET' && request.url.startsWith('/visual/')) {
    try {
      if (await serveComparison(request, reply)) return
      reply.writeHead(404).end()
    } catch {
      reply.writeHead(500).end()
    }
    return
  }
  if (request.method === 'POST' && request.url === '/api/sync') {
    if (request.headers['x-ink-sync-token'] !== token) {
      response(reply, 403, {
        ok: false,
        message: 'Invalid local panel token.',
        log: '',
        changes: [],
        summary: {}
      })
      return
    }
    let ownsOperation = false
    try {
      const input = await readJson(request)
      if (busy) {
        response(reply, 409, {
          ok: false,
          message: '面板正在运行任务，请稍后重试。',
          log: '',
          changes: [],
          summary: {}
        })
        return
      }
      busy = true
      ownsOperation = true
      if (input?.action === 'diff') {
        if (!review || input.reviewId !== review.id || !review.names.has(input.name)) {
          response(reply, 409, { message: '该文件不在当前待核对列表中，请重新预览。' })
          return
        }
        const detail = await runSync({ ...review.opts, action: 'diff', name: input.name })
        if (detail.status !== 0) throw new Error(detail.log.trim())
        response(reply, 200, { sections: JSON.parse(detail.stdout) })
        return
      }
      const opts = requestOptions(input)
      const key = JSON.stringify({ ...opts, action: 'preview' })
      if (opts.action === 'visual') {
        if (previewKey !== key) {
          response(reply, 409, { ok: false, message: '请先用当前目录和选项完成同步预览。' })
          return
        }
        await clearComparison()
        const id = randomBytes(16).toString('hex')
        const beforeBase = '/visual/' + id + '/before'
        const afterBase = '/visual/' + id + '/after'
        const controller = new AbortController()
        building = controller
        const cancel = () => controller.abort()
        reply.once('close', cancel)
        try {
          const built = await buildVisualComparison({
            ...opts,
            beforeBase,
            afterBase,
            signal: controller.signal
          })
          if (controller.signal.aborted) {
            await built.cleanup()
            return
          }
          const routes = [
            { path: built.home, label: '首页' },
            ...built.articles.map(({ path, title }) => ({ path, label: title }))
          ]
          const documents = new Set(
            routes.map((route) =>
              path.posix.join(decodeURIComponent(route.path), 'index.html').slice(1)
            )
          )
          comparison = { ...built, id, documents }
          response(reply, 200, {
            ok: true,
            pages: routes.map(({ path, label }) => ({
              label,
              before: beforeBase + path,
              after: afterBase + path
            }))
          })
        } finally {
          reply.off('close', cancel)
          building = undefined
        }
        return
      }
      previewKey = undefined
      review = null
      await clearComparison()
      const result = await runSync(opts)
      const parsed = parseLog(result.log)
      const ok = result.status === 0
      if (opts.action === 'preview' && ok) previewKey = key
      if (opts.action === 'preview' && (ok || result.status === 2)) {
        const reviewable = parsed.changes.filter(({ kind }) =>
          ['REVIEW', 'CONFLICT', 'KEEP LOCAL (REVIEWED)', 'USE THEME (REVIEWED)'].includes(kind)
        )
        if (reviewable.length > 0) {
          review = {
            id: randomBytes(16).toString('hex'),
            opts,
            names: new Set(reviewable.map(({ name }) => name))
          }
        }
      }
      response(reply, ok ? 200 : 422, {
        ok,
        reviewId: review?.id,
        message: ok
          ? opts.action === 'preview'
            ? '预览完成，尚未写入任何文件。'
            : '同步已应用。请检查 Git diff。'
          : result.status === 2
            ? '有文件需要人工处理；没有写入任何文件。'
            : '同步未完成；请查看日志。',
        log: result.log,
        ...parsed
      })
    } catch (error) {
      response(reply, 400, {
        ok: false,
        message: error.message,
        log: '',
        changes: [],
        summary: {}
      })
    } finally {
      if (ownsOperation) busy = false
    }
    return
  }
  reply.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  reply.end('Not found')
})

async function stop() {
  building?.abort()
  server.close()
  server.closeAllConnections()
  await clearComparison()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)

server.listen({ host, port: defaults.port }, () => {
  const address = server.address()
  const url = `http://${host}:${address.port}`
  console.log(`Theme sync panel: ${url}\nPress Ctrl+C to stop.`)
  if (defaults.open) openBrowser(url)
})
