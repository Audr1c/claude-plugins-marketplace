// La section « Paramètres » du panneau : elle prend la place de la page principale.
import type { ClientElements } from 'claude-code'

import type { Brief, Lang, Prefs, Report } from '../types'
import { SWATCHES } from './colors'
import type { Chosen } from './colors'
import { colorOf, displayName } from './format'
import type { Fresh } from './fresh'
import { CHEVRON_DOWN, CHEVRON_UP, PALETTE, SETTINGS, swatch } from './icons'
import { LOCALES } from './locales'
import { BRIEFS, PARALLELS, PLUGIN_ROLES, REPORTS, WINDOWS } from './prefs'

type Elements = Pick<ClientElements, 'Box' | 'Button' | 'Text' | 'Select'> & { Svg?: (props: { source: string; alt: string; width?: number; height?: number }) => any }

/** Au-delà, les membres se règlent par commande : le panneau a une taille limitée. */
export const MEMBERS_MAX = 10
/** Pastilles par rangée de la grille. */
const PER_ROW = 5
const NAME_COLUMN = 16
const WINDOW_COLUMN = 12
/** Sous la colonne Couleur : les deux colonnes et leurs écarts. */
const GRID_INDENT = NAME_COLUMN + WINDOW_COLUMN + 2
/** Place que prend la grille des pastilles. */
const GRID_COLUMNS = 20
const DIVIDER =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 1" preserveAspectRatio="none" width="100%" height="1"><rect width="100" height="1" fill="#8A8A8A" fill-opacity="0.3"/></svg>'

export const settingsSection = (
  { Box, Button, Text, Select, Svg }: Elements,
  { fresh, lang, surface, columns, roles, members, chosen, grid, prefs, sheets, choose, openGrid, reset, chooseWindow, chooseReport, chooseBrief, chooseParallel, chooseLang, close }: {
    fresh: Fresh
    lang: Lang
    surface: string
    /** La largeur du panneau, en cellules. */
    columns: number
    roles: string[]
    members: string[]
    chosen: Chosen
    /** Le rôle dont la grille de couleurs est ouverte. */
    grid: string | null
    prefs: Prefs
    /** La fenêtre écrite dans chaque fiche. */
    sheets: Record<string, number | undefined>
    choose: (name: string, color: string | null) => Promise<unknown>
    openGrid: (name: string | null) => Promise<unknown>
    reset: () => Promise<unknown>
    chooseWindow: (type: string, size: number | null) => Promise<unknown>
    chooseReport: (report: Report) => Promise<unknown>
    chooseBrief: (brief: Brief) => Promise<unknown>
    chooseParallel: (limit: number) => Promise<unknown>
    chooseLang: (lang: Lang) => Promise<unknown>
    close: () => Promise<unknown>
  },
) => {
  const tx = LOCALES[lang]
  const isTerminal = surface === 'terminal'
  // L'application mobile peut ne pas dessiner `Select`, sans le dire : des boutons à la place.
  const hasSelect = surface !== 'mobile'
  // « 150k » ou « 150 k ».
  const size = (n: number | undefined) => (n === undefined ? tx.windowUnset : tx.count(n))
  // Au bureau, les lignes respirent ; ailleurs, elles se suivent.
  const lineGap = surface === 'desktop' ? ('sm' as const) : undefined
  // Sans la place, au terminal ou au téléphone, la grille reste à gauche.
  const gridIndent = !isTerminal && hasSelect && columns >= GRID_INDENT + GRID_COLUMNS ? GRID_INDENT : undefined
  const divider = Svg ? <Svg source={DIVIDER} alt="" height={1} /> : <Text dimColor>{'─'.repeat(columns)}</Text>

  const title = (icon: string, text: string) => (
    <Box flexDirection="row" alignItems="center" columnGap={1}>
      {Svg && <Svg source={icon} alt={text} width={14} height={14} />}
      <Text weight="semibold">{text}</Text>
    </Box>
  )

  /** Le choix en cours est encadré, coché et en gras : jamais la seule couleur. */
  const option = (key: string, text: string, isChosen: boolean, pick: () => Promise<unknown>) => {
    const control = fresh.button(key, pick)

    if (isTerminal) {
      return (
        <Button {...control} plain>
          <Text weight={isChosen ? 'bold' : undefined} dimColor={!isChosen}>
            {isChosen ? `[✓ ${text}]` : ` ${text} `}
          </Text>
        </Button>
      )
    }

    return (
      <Box borderStyle="round" borderColor={isChosen ? 'text' : 'promptBorder'} paddingX={1}>
        <Button {...control} plain>
          <Text weight={isChosen ? 'bold' : undefined} dimColor={!isChosen}>
            {isChosen ? `✓ ${text}` : text}
          </Text>
        </Button>
      </Box>
    )
  }

  /** Une liste à choix unique ; sans `Select`, les mêmes choix en boutons. */
  const picker = (key: string, options: { value: string; label: string }[], value: string, pick: (value: string) => Promise<unknown>) =>
    hasSelect ? (
      <Select {...fresh.select(key, picked => void pick(picked))} options={options} value={value} />
    ) : (
      <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
        {options.map(o => option(`${key}-${o.value}`, o.label, o.value === value, () => pick(o.value)))}
      </Box>
    )

  const windowCell = (name: string) => {
    if (name === 'lead') {
      return <Text dimColor>{tx.session}</Text>
    }

    // Un membre ajouté ne peut pas être redéclaré sous son nom : sa valeur se lit, elle se change dans sa fiche.
    if (!PLUGIN_ROLES.includes(name)) {
      return <Text dimColor>{size(sheets[name])}</Text>
    }

    // La liste fermée montre le libellé choisi : une étoile marque la valeur de la fiche, sans élargir la colonne.
    const fromSheet = size(sheets[name])
    const unset = !hasSelect ? tx.windowDefault(fromSheet) : sheets[name] === undefined ? fromSheet : `${fromSheet} *`
    const options = [{ value: 'default', label: unset },...WINDOWS.map(n => ({ value: String(n), label: size(n) }))]

    return picker(`window-${name}`, options, String(prefs.windows[name] ?? 'default'), value => chooseWindow(name, value === 'default' ? null : Number(value)))
  }

  const colorButton = (name: string, active: string) => {
    const isOpen = grid === name
    const label = tx.colorOf(displayName(lang, name))
    return (
      <Button {...fresh.button(`color-${name}`, () => openGrid(isOpen ? null : name))} label={label}>
        {Svg ? (
          <Box flexDirection="row" alignItems="center" columnGap={1}>
            <Svg source={swatch(active, false)} alt={label} width={16} height={16} />
            <Svg source={isOpen ? CHEVRON_UP : CHEVRON_DOWN} alt={isOpen ? tx.collapse : tx.expand} width={12} height={12} />
          </Box>
        ) : (
          <Text>
            <Text color={active}>■</Text> {isOpen ? '⌃' : '⌄'}
          </Text>
        )}
      </Button>
    )
  }

  const colorGrid = (name: string, active: string) => (
    <Box flexDirection="column" alignSelf="flex-start" marginLeft={gridIndent} borderStyle="round" borderColor="text" paddingX={1}>
      {Array.from({ length: Math.ceil(SWATCHES.length / PER_ROW) }, (_, i) => (
        <Box flexDirection="row" columnGap={1}>
          {SWATCHES.slice(i * PER_ROW, (i + 1) * PER_ROW).map(color => {
            const isChosen = color === active
            const label = isChosen ? `✓ ${color}` : color

            return (
              <Button {...fresh.button(`swatch-${name}-${color}`, () => choose(name, color))} plain label={label}>
                {Svg ? <Svg source={swatch(color, isChosen)} alt={label} width={20} height={20} /> : <Text color={color}>{isChosen ? '[✓]' : ' ■ '}</Text>}
              </Button>
            )
          })}
        </Box>
      ))}
      {chosen[name] !== undefined && (
        <Box flexDirection="row">
          <Button {...fresh.button(`default-${name}`, () => choose(name, null))}>
            {tx.byDefault}
          </Button>
        </Box>
      )}
    </Box>
  )

  const row = (name: string) => {
    const active = colorOf(name, chosen[name])

    return (
      <Box key={`role-${name}`} flexDirection="column">
        <Box flexDirection="row" alignItems="center" columnGap={1}>
          <Box width={NAME_COLUMN} flexShrink={0}>
            <Text color={active} weight="semibold" wrap="truncate-end">
              {displayName(lang, name)}
            </Text>
          </Box>
          {/* Sans Select, la valeur passe sous le nom : les boutons ne tiennent pas dans une colonne. */}
          {hasSelect && (
            <Box width={WINDOW_COLUMN} flexShrink={0}>
              {windowCell(name)}
            </Box>
          )}
          {colorButton(name, active)}
          {/* Une couleur tapée à la main n'a pas de pastille : son code la désigne. */}
          {!SWATCHES.includes(active) && <Text dimColor>✓ {active}</Text>}
        </Box>
        {!hasSelect && windowCell(name)}
        {grid === name && colorGrid(name, active)}
      </Box>
    )
  }

  const setting = (label: string, control: any, weight?: 'semibold') => (
    <Box flexDirection="row" flexWrap="wrap" justifyContent="space-between" alignItems="center" columnGap={2}>
      <Text weight={weight}>{label}</Text>
      {control}
    </Box>
  )

  return (
    <Box flexDirection="column" rowGap={1}>
      <Box flexDirection="row" justifyContent="space-between" alignItems="center">
        {title(SETTINGS, tx.settings)}
        <Button {...fresh.button('settings-close', close)}>
          {tx.close}
        </Button>
      </Box>

      <Box flexDirection="column">
        <Box flexDirection="row" alignItems="center" columnGap={1}>
          {title(PALETTE, tx.rolesTitle)}
          <Text dimColor>{tx.rolesHint}</Text>
        </Box>
        {hasSelect && (
          <Box flexDirection="row" columnGap={1}>
            <Box width={NAME_COLUMN} flexShrink={0}>
              <Text dimColor>{tx.roleColumn}</Text>
            </Box>
            <Box width={WINDOW_COLUMN} flexShrink={0}>
              <Text dimColor>{tx.windowColumn}</Text>
            </Box>
            <Text dimColor>{tx.colorColumn}</Text>
          </Box>
        )}
        <Box flexDirection="column" rowGap={lineGap}>
          {[...roles, ...members.slice(0, MEMBERS_MAX)].map(row)}
        </Box>
        {members.length > MEMBERS_MAX && <Text dimColor>{tx.moreMembers(members.length - MEMBERS_MAX)}</Text>}
        <Text dimColor>{[tx.windowNext, members.length > 0 && tx.windowMembers, hasSelect && tx.windowStar].filter(Boolean).join(' ')}</Text>
        {Object.keys(chosen).length > 0 && (
          <Box flexDirection="row">
            <Button {...fresh.button('reset-colors', reset)}>
              {tx.resetColors}
            </Button>
          </Box>
        )}
      </Box>

      {divider}

      <Box flexDirection="column" rowGap={lineGap}>
        <Text weight="semibold">{tx.communication}</Text>
        {setting(
          tx.report,
          <Box flexDirection="row" columnGap={1}>
            {REPORTS.map(r => option(`report-${r}`, tx.reports[r], prefs.report === r, () => chooseReport(r)))}
          </Box>,
        )}
        {setting(
          tx.brief,
          <Box flexDirection="row" columnGap={1}>
            {BRIEFS.map(b => option(`brief-${b}`, tx.briefs[b], prefs.brief === b, () => chooseBrief(b)))}
          </Box>,
        )}
        {setting(
          tx.parallel,
          picker(
            'parallel',
            PARALLELS.map(n => ({ value: String(n), label: n === 0 ? tx.noLimit : String(n) })),
            String(prefs.parallel),
            value => chooseParallel(Number(value)),
          ),
        )}
        <Text dimColor>{tx.communicationNext}</Text>
      </Box>

      {divider}

      {setting(
        tx.interfaceLanguage,
        <Box flexDirection="row" columnGap={1}>
          {option('lang-en', 'English', lang === 'en', () => chooseLang('en'))}
          {option('lang-fr', 'Français', lang === 'fr', () => chooseLang('fr'))}
        </Box>,
        'semibold',
      )}
    </Box>
  )
}
