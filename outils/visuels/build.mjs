// Builds the README images from the mods' real render output (harness.mjs) and screenshots them with Chrome.
// Usage: TZ=Europe/Paris node build.mjs <marketplace repo dir> [texts in the image paths, to redo only those]
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { equipeScenario } from './scenario-equipe.mjs'

const REPO = process.argv[2]
const run = (bundle, sc) => JSON.parse(execFileSync('node', ['harness.mjs', bundle, sc], { encoding: 'utf8' }))
const base = JSON.parse(readFileSync('base.json', 'utf8'))

const BAND = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 110, scroll: { offset: 0, bodyRows: 9 }, view: {} }
const tbPane = { title: 'Claude Usage Plugin', isFocused: false, bodyColumns: 62, placement: 'dock', scroll: { offset: 0, bodyRows: 120 }, view: {} }
const rgPane = { title: 'Réglages', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 80 }, view: {} }
const MODE = { type: 'Text', props: { dimColor: true }, children: ['Auto'] }

// The mod reads its own version, and the published one "on GitHub": both are the repository's manifest, so it is up to date.
const published = plugin => {
  const manifest = `${REPO}/plugins/${plugin}/.claude-plugin/plugin.json`
  return { files: { '/plugin/x/.claude-plugin/plugin.json': manifest }, routes: { 'raw.githubusercontent.com': manifest } }
}
const tbScenario = lang => writeFileSync(`sc-tb-${lang}.json`, JSON.stringify({
  ...base, server: 'latest.json', ...published('usage-bars'), timers: true, engine: null, store: { lang },
  surfaces: [
    ...['mini', 'rythme', 'detail'].map(v => ({ name: v, component: 'AbovePrompt', props: BAND, state: { 'usage-bars.variant': v } })),
    { name: 'pane', component: 'Pane', requestId: 'usage-bars', props: tbPane },
  ],
}))
tbScenario('en')
tbScenario('fr')
writeFileSync('sc-rg.json', JSON.stringify({
  ...base, engine: MODE, skills: [['explication', 'high'], ['challenge', 'xhigh']],
  surfaces: [
    { name: 'footer', component: 'SessionMode', props: {} },
    { name: 'pane', component: 'Pane', requestId: 'reglages', props: rgPane },
  ],
}))
const tb = run('./usage-bars.mjs', 'sc-tb-fr.json')
const tbEn = run('./usage-bars.mjs', 'sc-tb-en.json')
const rg = run('./reglages.mjs', 'sc-rg.json')

// The agent sheets the mod reads for each agent's compaction limit.
const sheets = Object.fromEntries(readdirSync(`${REPO}/plugins/equipe/agents`).map(n => [`/plugin/x/agents/${n}`, `${REPO}/plugins/equipe/agents/${n}`]))

// equipe: a recorded session is replayed first, then its pane, one card and its timeline are drawn, in each language.
const eqScenario = lang => {
  const props = { title: lang === 'fr' ? 'Équipe' : 'Team', isFocused: false, bodyColumns: 56, placement: 'dock', scroll: { offset: 0, bodyRows: 120 }, view: {} }
  const surface = (name, more) => ({ name, component: 'Pane', requestId: 'equipe', surface: 'desktop', props, ...more })
  const { files, routes } = published('equipe')
  writeFileSync(`sc-equipe-${lang}.json`, JSON.stringify({
    ...base, files: { ...files, ...sheets }, routes, store: { lang }, ...equipeScenario(base.now, lang),
    // The app's cell, in px.
    app: { cell: 10 },
    clients: Object.fromEntries(['card', 'timeline', 'journal', 'link'].map(n => [`./${n}.tsx`, `./equipe-${n}.mjs`])),
    surfaces: [
      // fold-ec opens the finished scout, fold-pl folds the running writer to keep the picture short.
      surface('pane', { press: ['fold-ec', 'fold-pl'] }),
      surface('card', { pick: 'row-co', frame: true }),
      // The banner's timeline leaves out the added member, to fit its card.
      surface('frise', { pick: 'timeline', parent: true, without: 'track-tr' }),
      // Last: it leaves the pane on its Settings, the coder's colour grid open and its context window set to 300k.
      surface('settings', { press: ['settings-open', 'color-equipe:coder'], select: [['window-equipe:coder', '300000']] }),
    ],
  }))
  return run('./equipe.mjs', `sc-equipe-${lang}.json`)
}
const eq = eqScenario('fr')
const eqEn = eqScenario('en')

const CSS = `
@font-face { font-family: Plex; src: local("IBM Plex Sans"), local("IBMPlexSans"); }
:root, .light { --bg:#FAF9F5; --panel:#FFFFFF; --fg:#141413; --dim:#87867F; --line:#E8E6DC; --chrome:#F0EEE6; --soft:#F5F4EE; --code:#F0EEE6; --error:#B53333; --success:#4A7030; --warning:#8F5B00; }
.dark { --bg:#1F1E1D; --panel:#262624; --fg:#F5F4EE; --dim:#A6A39A; --line:#3D3D3A; --chrome:#2B2A27; --soft:#30302E; --code:#30302E; --error:#F0857C; --success:#9CC27E; --warning:#E0B04A; }
* { box-sizing:border-box; margin:0; }
body { background:transparent; font-family:"IBM Plex Sans","DejaVu Sans",sans-serif; font-size:15px; color:var(--fg); }
.mono, .btn, pre, code { font-family:"Cascadia Mono","DejaVu Sans Mono",monospace; }
.t { white-space:pre; }
.trunc { overflow:hidden; text-overflow:ellipsis; }
.box { display:flex; min-width:0; }
.btn { white-space:pre; border:1px solid var(--line); border-radius:6px; padding:0 .45em; background:var(--soft); color:var(--fg); }
.btn.plain { border:none; background:none; padding:0; color:var(--fg); }
.shot { display:inline-block; padding:28px; }
.win { background:var(--bg); border:1px solid var(--line); border-radius:12px; overflow:hidden; box-shadow:0 10px 30px rgba(0,0,0,.12); color:var(--fg); }
.bar { height:38px; background:var(--chrome); border-bottom:1px solid var(--line); display:flex; align-items:center; padding:0 14px; gap:8px; color:var(--dim); font-size:13px; }
.dot { width:11px; height:11px; border-radius:50%; background:var(--line); }
.cols { display:flex; }
.main { display:flex; flex-direction:column; padding:18px 22px 18px; gap:14px; }
.msg { color:var(--fg); line-height:1.5; }
.msg .who { color:var(--dim); font-size:13px; margin-bottom:4px; }
.band { padding:8px 4px 2px; line-height:1.55; }
.prompt { border:1px solid var(--line); border-radius:14px; background:var(--panel); padding:12px 14px 10px; }
.ph { color:var(--dim); margin-bottom:14px; }
.foot { display:flex; justify-content:space-between; align-items:center; color:var(--dim); font-size:13px; }
.side { border-left:1px solid var(--line); background:var(--panel); display:flex; flex-direction:column; }
.side .head { padding:10px 16px; border-bottom:1px solid var(--line); font-weight:600; font-size:14px; }
.side .body { padding:12px 16px 16px; line-height:1.5; font-size:14px; }
.label { font-size:12px; letter-spacing:.06em; text-transform:uppercase; color:var(--dim); margin:0 0 6px 2px; }
.stack { display:flex; flex-direction:column; gap:18px; }
.side img { max-width:100%; height:auto; }
.side .body .box .box { width:auto; }
.eq .t { white-space:pre-wrap; }
.eq .t.trunc, .eq .t.trunc .t { white-space:pre; }
.eq .btn { font-family:inherit; }
.eq .btn.plain { display:block; white-space:normal; border:none; background:none; padding:0; min-width:0; }
.eq .btn:not(.plain) { font-size:.92em; padding:.1em .7em; }
.eq .btn.dim { color:var(--dim); }
.eq img { flex-shrink:0; }
.sel { display:inline-flex; align-items:center; gap:.9em; white-space:pre; border:1px solid var(--line); border-radius:6px; padding:.1em .7em; background:var(--soft); }
.sel i { width:6px; height:6px; border:solid var(--dim); border-width:0 1.5px 1.5px 0; transform:translateY(-2px) rotate(45deg); }
.zoom { zoom:1.5; font-size:14px; line-height:1.5; padding:14px 16px; }
.hl { display:inline-flex; outline:2px solid #D97757; outline-offset:3px; border-radius:8px; }
`
const page = (theme, body, width) =>
  `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body class="${theme}"><div id="shot" class="shot ${theme}" style="width:${width}px">${body}</div></body></html>`

const chat = `<div class="msg"><div class="who">Claude</div>Les tests passent. J'ai aussi mis à jour le README avec la nouvelle option.</div>`
const prompt = right => `<div class="prompt"><div class="ph">Réponds à Claude…</div><div class="foot"><span>Opus 5.6</span><span>${right}</span></div></div>`
const chatEn = `<div class="msg"><div class="who">Claude</div>The tests pass. I also updated the README with the new option.</div>`
const promptEn = `<div class="prompt"><div class="ph">Reply to Claude…</div><div class="foot"><span>Opus 5.6</span><span>Auto</span></div></div>`
const window_ = (inner, title = 'Claude · Code') => `<div class="win"><div class="bar"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span style="margin-left:8px">${title}</span></div>${inner}</div>`

// equipe: the team's pane alone, its name in the title bar.
const eqWindow = (theme, render, title) => page(theme, window_(`<div class="side eq" style="border:none"><div class="body">${render.pane}</div></div>`, title), 616)
const eqCard = (theme, render) => page(theme, `<div class="win side eq zoom" style="width:470px">${render.card}</div>`, 761)

const eqSettings = (theme, render, title) => page(theme, window_(`<div class="side eq" style="border:none"><div class="body">${render.settings}</div></div>`, title), 616)

const pages = {
  // equipe, en anglais (README.md)
  'plugins/equipe/docs/en/panel-light.png': eqWindow('light', eqEn, 'Team'),
  'plugins/equipe/docs/en/panel-dark.png': eqWindow('dark', eqEn, 'Team'),
  'plugins/equipe/docs/en/card-light.png': eqCard('light', eqEn),
  'plugins/equipe/docs/en/card-dark.png': eqCard('dark', eqEn),
  'plugins/equipe/docs/en/settings-light.png': eqSettings('light', eqEn, 'Team'),
  'plugins/equipe/docs/en/settings-dark.png': eqSettings('dark', eqEn, 'Team'),
  // equipe, en français (README.fr.md)
  'plugins/equipe/docs/panneau-clair.png': eqWindow('light', eq, 'Équipe'),
  'plugins/equipe/docs/panneau-sombre.png': eqWindow('dark', eq, 'Équipe'),
  'plugins/equipe/docs/carte-clair.png': eqCard('light', eq),
  'plugins/equipe/docs/carte-sombre.png': eqCard('dark', eq),
  'plugins/equipe/docs/parametres-clair.png': eqSettings('light', eq, 'Équipe'),
  'plugins/equipe/docs/parametres-sombre.png': eqSettings('dark', eq, 'Équipe'),
  // usage-bars, en anglais (README.md)
  'plugins/usage-bars/docs/en/band-light.png': page('light', window_(`<div class="main">${chatEn}<div class="band">${tbEn.rythme}</div>${promptEn}</div>`), 980),
  'plugins/usage-bars/docs/en/band-dark.png': page('dark', window_(`<div class="main">${chatEn}<div class="band">${tbEn.rythme}</div>${promptEn}</div>`), 980),
  'plugins/usage-bars/docs/en/versions.png': page('dark', `<div class="win" style="padding:20px 22px"><div class="stack">${[['mini', 'Mini'], ['rythme', 'Pace (default)'], ['detail', 'Detail']].map(([k, n]) => `<div><div class="label">${n}</div><div class="band">${tbEn[k]}</div></div>`).join('')}</div></div>`, 1060),
  'plugins/usage-bars/docs/en/panel.png': page('dark', `<div class="win side" style="border:1px solid var(--line)"><div class="head">Claude Usage Plugin</div><div class="body">${tbEn.pane}</div></div>`, 540),
  // usage-bars, en français (README.fr.md)
  'plugins/usage-bars/docs/bande-clair.png': page('light', window_(`<div class="main">${chat}<div class="band">${tb.rythme}</div>${prompt('<span>Auto</span>')}</div>`), 980),
  'plugins/usage-bars/docs/bande-sombre.png': page('dark', window_(`<div class="main">${chat}<div class="band">${tb.rythme}</div>${prompt('<span>Auto</span>')}</div>`), 980),
  'plugins/usage-bars/docs/versions.png': page('dark', `<div class="win" style="padding:20px 22px"><div class="stack">${[['mini', 'Mini'], ['rythme', 'Rythme (par défaut)'], ['detail', 'Détail']].map(([k, n]) => `<div><div class="label">${n}</div><div class="band">${tb[k]}</div></div>`).join('')}</div></div>`, 1060),
  'plugins/usage-bars/docs/panneau.png': page('dark', `<div class="win side" style="border:1px solid var(--line)"><div class="head">Plugin Claude Usage</div><div class="body">${tb.pane}</div></div>`, 540),
  // reglages
  'plugins/reglages/docs/pied-clair.png': page('light', window_(`<div class="cols"><div class="main" style="flex:1">${chat}<div style="flex:1"></div>${prompt(`<span class="hl" style="padding:2px 6px">${rg.footer}</span>`)}</div><div class="side" style="width:430px"><div class="head">Réglages</div><div class="body">${rg.pane}</div></div></div>`), 1100),
  'plugins/reglages/docs/pied-sombre.png': page('dark', window_(`<div class="cols"><div class="main" style="flex:1">${chat}<div style="flex:1"></div>${prompt(`<span class="hl" style="padding:2px 6px">${rg.footer}</span>`)}</div><div class="side" style="width:430px"><div class="head">Réglages</div><div class="body">${rg.pane}</div></div></div>`), 1100),
}

// Marketplace banner (1280 × 640: also GitHub's social preview size).
const card = (title, sub, inner) => `<div class="win" style="padding:11px 18px"><div style="font-weight:700;font-size:17px">${title}</div><div style="color:var(--dim);font-size:13px;margin:2px 0 9px">${sub}</div>${inner}</div>`
pages['docs/banniere.png'] = page('dark', `
<div style="width:1224px;height:584px;border-radius:18px;background:radial-gradient(1200px 500px at 0% 0%, #2E2B27 0%, #1F1E1D 60%);border:1px solid var(--line);padding:46px 52px;display:flex;gap:44px;color:var(--fg)">
  <div style="flex:0 0 430px;display:flex;flex-direction:column">
    <div style="display:flex;gap:8px;margin-bottom:22px">${['#6A9BCC', '#D97757', '#8B6FB0'].map(c => `<span style="width:34px;height:8px;border-radius:4px;background:${c}"></span>`).join('')}</div>
    <div style="font-size:46px;font-weight:700;line-height:1.08">Plugins<br>Claude Code</div>
    <div style="color:var(--dim);font-size:18px;margin-top:14px;line-height:1.45">Barres d'usage, réglages de collaboration et équipe d'agents suivie en direct.</div>
    <div style="flex:1"></div>
    <pre style="background:#141413;border:1px solid var(--line);border-radius:10px;padding:14px 16px;font-size:11px;line-height:1.9;color:#F5F4EE"><span style="color:#A6A39A">claude plugin marketplace add</span> Audr1c/claude-plugins-marketplace
<span style="color:#A6A39A">claude plugin install</span> <span style="color:#D97757">usage-bars</span>@audr1c
<span style="color:#A6A39A">claude plugin install</span> <span style="color:#8B6FB0">reglages</span>@audr1c
<span style="color:#A6A39A">claude plugin install</span> <span style="color:#9CC27E">equipe</span>@audr1c</pre>
  </div>
  <div style="flex:1;display:flex;flex-direction:column;gap:18px;justify-content:center;min-width:0;gap:12px">
    ${card('usage-bars', 'Fenêtre de 5 h, semaine et contexte, avec un repère de rythme', `<div class="band" style="font-size:13.5px">${tb.rythme}</div>`)}
    ${card('reglages', 'Implication, explication, challenge : de low à ultra', `<div style="display:flex;align-items:center;gap:26px"><div style="font-size:24px;padding:4px 12px;border:1px solid var(--line);border-radius:12px;background:#141413">${rg.footer}</div><div style="font-size:13.5px;line-height:1.8;white-space:nowrap">${[['#6A9BCC', 'Implication', 'medium', "tu valides l'orientation"], ['#8B6FB0', 'Explication', 'high', '+ le pourquoi, le piège'], ['#D97757', 'Challenge', 'xhigh', 'je cherche les failles']].map(([c, n, l, m]) => `<div><b style="color:${c}">${n}</b> <span style="color:var(--dim)">· ${l} · ${m}</span></div>`).join('')}</div></div>`)}
    ${card('equipe', 'Des agents spécialisés au travail en parallèle, suivis en direct', `<div class="eq" style="font-size:12px;line-height:1.3">${eq.frise}</div>`)}
  </div>
</div>`, 1280)

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--font-render-hinting=none', '--disable-crash-reporter', '--disable-breakpad'] })
const tab = await browser.newPage()
await tab.setViewport({ width: 1400, height: 900, deviceScaleFactor: 2 })
const only = process.argv.slice(3)
for (const [out, html] of Object.entries(pages).filter(([out]) => !only.length || only.some(text => out.includes(text)))) {
  writeFileSync('page.html', html)
  await tab.goto(`file://${process.cwd()}/page.html`)
  await tab.evaluate(() => document.fonts.ready)
  const el = await tab.$('#shot')
  mkdirSync(`${REPO}/${out.split('/').slice(0, -1).join('/')}`, { recursive: true })
  await el.screenshot({ path: `${REPO}/${out}`, omitBackground: true })
  writeFileSync(`html-${out.replace(/\//g, '_')}.html`, html)
  console.log('ok', out)
}
await browser.close()
