// La ligne des mises à jour, en bas du panneau.
import type { ClientElements } from 'claude-code'

import type { Check, Install, Lang, NewVersion } from '../types'
import type { Fresh } from './fresh'
import { LOCALES } from './locales'
import { UPDATE_COMMAND, isNewer } from './updates'

type Elements = Pick<ClientElements, 'Box' | 'Button' | 'Text'>

export const updateLine = (
  { Box, Button, Text }: Elements,
  { lang, now, found, seen, progress, isInstalling, isChecking, fresh, check, install, copy }: {
    lang: Lang
    now: number
    found: NewVersion | null
    seen: Check | null
    progress: Install | null
    isInstalling: boolean
    isChecking: boolean
    fresh: Fresh
    check: () => Promise<unknown>
    install: (version: string) => Promise<unknown>
    copy: (text: string, surface: string) => Promise<unknown>
  },
) => {
  const tx = LOCALES[lang]
  const t = tx.update
  // La version à proposer, et ce que l'installation demandée est devenue.
  const current = seen?.current ?? null
  const latest = found && (current === null || isNewer(found.latest, current)) ? found.latest : null
  const isDone = progress?.state === 'done' && current !== null && isNewer(progress.version, current) && !(latest && isNewer(latest, progress.version))
  const since = seen?.checkedAt == null ? null : now - seen.checkedAt
  const status = isChecking
    ? [t.checking]
    : since === null
      ? [t.never]
      : [since < 60_000 ? t.checkedNow : t.checkedAgo(tx.duration(since)), seen?.isFailed ? t.checkFailed : latest && !isDone ? t.isAvailable(latest) : t.isUpToDate]
  const isBusy = progress?.state === 'installing' && isInstalling
  const offered = !isBusy && !isDone && latest !== null && found !== null ? latest : null

  return (
    <Box flexDirection="column">
      {isBusy && <Text weight="semibold">{t.installing(progress.version)}</Text>}
      {isDone && <Text color="success">{t.installed(progress.version)}</Text>}
      {offered !== null && <Text weight="semibold">{t.newVersion(offered, found!.current)}</Text>}
      {offered !== null && seen?.isLocal && <Text dimColor>{t.localCopy}</Text>}
      {offered !== null && !seen?.isLocal && (
        <Box flexDirection="row">
          <Button {...fresh.button('update-install', () => install(offered))}>
            {t.updateTo(offered)}
          </Button>
        </Box>
      )}
      {offered !== null && !seen?.isLocal && progress?.state === 'failed' && progress.version === offered && (
        <Box flexDirection="column">
          <Text color="error">{t.installFailed(progress.reason)}</Text>
          <Text dimColor>{t.how}</Text>
          <Text mono>{UPDATE_COMMAND}</Text>
          <Box flexDirection="row">
            <Button {...fresh.button('update-copy', press => copy(UPDATE_COMMAND, press.surface))}>
              {t.copy}
            </Button>
          </Box>
        </Box>
      )}
      <Box flexDirection="row" flexWrap="wrap" alignItems="center" columnGap={2}>
        <Text dimColor>{[`equipe ${current ?? '?'}`, ...status].join(' · ')}</Text>
        <Button {...fresh.button('update-check', check)}>
          {t.check}
        </Button>
      </Box>
    </Box>
  )
}
