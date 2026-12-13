import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Axis, Levels } from '../types'

// Palette de claude-usage-tracker, comme le mod tracker-bars.
const BLUE = '#6A9BCC'
const CLAY = '#D97757'
const VIOLET = '#8B6FB0'

const PANE = 'reglages'
const PANE_TITLE = 'Réglages'
const AXES: Axis[] = ['implication', 'explication', 'challenge']
const NAMES = ['low', 'medium', 'high', 'xhigh', 'ultra']
const SHORT = ['low', 'med', 'high', 'xhigh', 'ultra']
const PERCENT = [10, 45, 60, 70, 80]
const LABEL: Record<Axis, string> = { implication: 'Implication', explication: 'Explication', challenge: 'Challenge' }
const ABBR: Record<Axis, string> = { implication: 'I', explication: 'E', challenge: 'C' }
const COLOR: Record<Axis, string> = { implication: BLUE, explication: VIOLET, challenge: CLAY }
const DEFAULT: Levels = { implication: 1, explication: 1, challenge: 1 }

/** Ce que fait chaque niveau, en quelques mots (résumé du CLAUDE.md global). */
const MEANING: Record<Axis, string[]> = {
  implication: [
    'je décide, tu relis',
    "tu valides l'orientation",
    'tu valides chaque décision',
    "ton idée d'abord, je complète",
    "tu es l'auteur, j'exécute",
  ],
  explication: [
    'la réponse seule',
    '+ une ligne par élément',
    '+ le pourquoi, le piège',
    '+ le modèle mental, un exemple',
    'mini-cours pour retenir',
  ],
  challenge: [
    'je corrige les erreurs',
    'je le dis une fois',
    'je questionne avant',
    'je cherche les failles',
    'avocat du diable',
  ],
}

const levels = atom({ plugin: 'reglages', key: 'levels' } as const, DEFAULT)
const pending = atom({ plugin: 'reglages', key: 'pending' } as const, false)

const clampLevel = (n: number) => Math.max(0, Math.min(4, n))

const named = (axis: Axis, n: number) => (axis === 'challenge' ? `${NAMES[n]} (${PERCENT[n]} %)` : NAMES[n])

/** La ligne d'état, comme dans le chat. */
const statusLine = (l: Levels) => AXES.map(a => `${LABEL[a]} ${named(a, l[a])}`).join(' · ')

/** Le libellé court du pied du prompt. */
const footer = (l: Levels) => AXES.map(a => `${ABBR[a]} ${SHORT[l[a]]}`).join(' · ')

// ---------- lecture d'un niveau, comme les skills ----------

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[−–]/g, '-')
    .trim()

// L'ordre compte : « très élevé » avant « élevé », « beaucoup plus » avant « plus ».
const ABSOLUTE: [RegExp, number][] = [
  [/\b(xhigh|x-high|extra[ -]?high|very high|tres (eleve|haut|fort))\b/, 3],
  [/\b(ultra|max|maximum|a fond|total|avocat du diable|devil'?s advocate)\b/, 4],
  [/\b(low|bas|faible|minimum|min|peu|pas de debat|execute)\b/, 0],
  [/\b(medium|med|moyen|normal|par defaut|defaut|default|standard)\b/, 1],
  [/\b(high|eleve|haut|fort|beaucoup|challenge-moi)\b/, 2],
]

const RELATIVE: [RegExp, number][] = [
  [/\b(beaucoup|bien|much|a lot) (plus|more)\b/, 2],
  [/\b(beaucoup|bien|much|a lot) (moins|less)\b/, -2],
  [/(\bplus\b|\bmonte\b|\bmore\b|\bup\b|^\+$)/, 1],
  [/(\bmoins\b|\bbaisse\b|\bless\b|\bdown\b|^-$)/, -1],
]

/**
 * Le niveau demandé par l'argument d'un skill, ou null s'il n'en demande pas
 * (sans argument : le skill affiche l'état sans rien changer).
 */
export const parseLevel = (axis: Axis, args: string | undefined, current: number): number | null => {
  const s = normalize(args ?? '')

  if (s === '') {
    return null
  }

  const pct = /(\d+)\s*%/.exec(s)

  if (pct && axis === 'challenge') {
    const v = Number(pct[1])
    let best = 0

    PERCENT.forEach((p, i) => {
      if (Math.abs(p - v) < Math.abs((PERCENT[best] ?? 0) - v)) {
        best = i
      }
    })

    return best
  }

  const digit = /^([0-4])\b/.exec(s)

  if (digit) {
    return Number(digit[1])
  }

  for (const [re, delta] of RELATIVE) {
    if (re.test(s)) {
      return clampLevel(current + delta)
    }
  }

  for (const [re, n] of ABSOLUTE) {
    if (re.test(s)) {
      return n
    }
  }

  return null
}

const setLevel = async ($: EngineInterface, axis: Axis, n: number) => {
  await update($, levels, l => ({ ...l, [axis]: clampLevel(n) }))
  $.ui.invalidate('ui.render')
}

/**
 * Un changement fait à la souris (pied du prompt, panneau, clic droit, /reglages reset) : le modèle ne l'a pas vu.
 * Le mod le note, et n'envoie qu'une courte note, avec l'état final, au prochain message de l'utilisateur :
 * dix clics font une seule note. Le prompt système ne change pas : le cache de la conversation reste valable.
 */
const tellModel = async ($: EngineInterface) => {
  const l = await read($, levels)
  const text = `L'utilisateur a changé un réglage de collaboration dans le mod « reglages » : ${statusLine(l)}. Applique ces niveaux à partir de maintenant.`

  try {
    await $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } })
  } catch {
    $.ui.toast('reglages : je n’ai pas pu prévenir Claude du changement.')
  }
}

const setByUser = async ($: EngineInterface, axis: Axis, n: number) => {
  await setLevel($, axis, n)
  await update($, pending, () => true)
}

const resetByUser = async ($: EngineInterface) => {
  await update($, levels, () => DEFAULT)
  await update($, pending, () => true)
  $.ui.invalidate('ui.render')
}

/** Points braille qui s'empilent, un caractère : ⡀ low, ⡄ medium, ⡆ high, ⡇ xhigh (une colonne pleine), ⣿ ultra (deux). */
const BRAILLE = ['⡀', '⡄', '⡆', '⡇', '⣿']
const dots = (n: number) => BRAILLE[n] ?? '?'

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'reglages',
      description: "Réglages d'implication, d'explication et de challenge : ouvrir le panneau, ou tout remettre en medium",
      argumentHint: 'reset',
    })

    return next(e)
  })

  on('command.run', { command: 'reglages' }, async ($, e) => {
    if (normalize(e.args) === 'reset') {
      await resetByUser($)

      return { text: `Réglages remis par défaut : ${statusLine(DEFAULT)}` }
    }

    await $.ui.open({ id: PANE, title: PANE_TITLE })

    return { text: `Panneau des réglages ouvert. ${statusLine(await read($, levels))}` }
  })

  // Un skill de réglage chargé change le niveau : le mod suit ce qui a vraiment été appliqué.
  on('tool.call', { tool: 'Skill' }, async ($, e, next) => {
    const ran = await next(e)
    const axis = AXES.find(a => normalize(e.skill).replace(/^.*:/, '') === a)

    if (axis && ran.deny === undefined && ran.isError !== true) {
      const now = await read($, levels)
      const to = parseLevel(axis, e.args, now[axis])

      if (to !== null && to !== now[axis]) {
        await setLevel($, axis, to)
      }
    }

    return ran
  })

  // Les changements faits à la souris partent en une seule note, avec le message de l'utilisateur.
  on('prompt.submit', async ($, e, next) => {
    if (await read($, pending)) {
      await update($, pending, () => false)
      await tellModel($)
    }

    return next(e)
  })

  // ---------- à droite du pied du prompt ----------

  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const l = await read($, levels)
    const { Box, Button, Text } = $.ui.resolve(e)
    // Le pied du prompt sert à voir : un braille en couleur par axe (la couleur dit l'axe, le braille le niveau).
    // Pour changer : ⚙ ouvre le panneau. L'app de bureau place ses boutons devant le texte, d'où ⚙ en premier.
    const engine = await next(e)

    return (
      <Box flexDirection="row" columnGap={1}>
        {engine}
        {AXES.map(a => (
          <Text color={COLOR[a]}>{dots(l[a])}</Text>
        ))}
        <Button
          key="footer-panel"
          plain
          onPress={async () => {
            await $.ui.open({ id: PANE, title: PANE_TITLE })
          }}
        >
          ⚙
        </Button>
      </Box>
    )
  })

  // ---------- le panneau, à la demande ----------

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const l = await read($, levels)
    const { Box, Button, Text } = $.ui.resolve(e)

    // Un cadre de la couleur de l'axe ; dedans, une ligne par niveau : symbole, bouton, ce qu'il fait.
    // Le niveau en cours : ▸ devant, symbole en couleur, bouton plein ; les autres en retrait.
    const axis = (a: Axis) => (
      <Box flexDirection="column" borderStyle="round" borderColor={COLOR[a]} paddingX={1}>
        <Text wrap="truncate-end">
          <Text color={COLOR[a]} bold>
            {LABEL[a]}
          </Text>
          <Text dimColor> · {named(a, l[a])}</Text>
        </Text>
        {NAMES.map((name, i) => {
          const isOn = i === l[a]

          return (
            <Box flexDirection="row" columnGap={1}>
              <Text color={isOn ? COLOR[a] : undefined} dimColor={!isOn} bold={isOn}>
                {isOn ? '▸' : ' '} {dots(i)}
              </Text>
              <Button key={`${a}-${name}`} plain dimColor={!isOn} onPress={() => setByUser($, a, i)}>
                {name.padEnd(6)}
              </Button>
              <Text dimColor={!isOn} wrap="truncate-end">
                {MEANING[a][i]}
              </Text>
            </Box>
          )
        })}
      </Box>
    )

    return (
      <Box flexDirection="column" rowGap={0}>
        {AXES.map(axis)}
        <Box flexDirection="row" columnGap={1} marginTop={1}>
          <Button key="reset" label="Tout en medium" plain dimColor onPress={() => resetByUser($)} />
          <Text dimColor wrap="truncate-end">
            · compte dès ton prochain message
          </Text>
        </Box>
      </Box>
    )
  })
}
