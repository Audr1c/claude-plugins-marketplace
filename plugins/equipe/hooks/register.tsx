import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Agent, LogKind, Status, Team } from '../types'
import { STATUS, colorOf, count, duration, modelColor } from './format'
import { EMPTY, LEAD, activeChildren, begin, byModel, callEnds, callStarts, charge, describeCall, finish, isActive, log, modelName, nameOf, needsRedraw, patch, setOpen, settle, shares, shortName, shownTokens, suspend, visibleRows } from './team'
import type { Row } from './team'

const PANE = 'equipe'
const TITLE = 'Équipe'
const POLL_MS = 1000
/** Agents terminés gardés à l'écran, en plus de ceux qui travaillent. */
const KEPT = 8

const team = atom({ plugin: 'equipe', key: 'team' } as const, EMPTY, { shape: 'team-2' })

/** L'heure de l'application (les tests peuvent la piloter) ; celle du système à défaut. */
const timeNow = async ($: EngineInterface) => {
  try {
    return await $.clock.now()
  } catch {
    return Date.now()
  }
}

/** Le panneau observe : une erreur ici ne doit jamais bloquer un outil, un agent ou un message. */
const change = async ($: EngineInterface, fn: (t: Team) => Team) => {
  try {
    await update($, team, fn)
  } catch {
    // Le prochain événement remettra le panneau à jour.
  }
}

const openPane = ($: EngineInterface) => $.ui.open({ id: PANE, title: TITLE })

/** Relit ce que seuls les relevés de l'application donnent : modèle, tokens, agent tué. */
const sync = async ($: EngineInterface) => {
  const before = await read($, team)
  const now = await timeNow($)

  // Le repli dépend de l'heure : il faut redessiner même si plus rien ne bouge.
  if (needsRedraw(before, now)) {
    $.ui.invalidate('ui.render')
  }

  if (!before.agents.some(isActive)) {
    return
  }

  const infos = await $.agent.list()
  const isStale = before.agents.some(a => {
    const info = infos.find(i => i.id === a.id)

    return (
      isActive(a) &&
      info !== undefined &&
      (info.tokenCount !== (a.tokens ?? 0) ||
        (info.model ?? a.model) !== a.model ||
        info.taskStatus === 'failed' ||
        info.taskStatus === 'killed')
    )
  })

  if (!isStale && settle(before, now) === before) {
    return
  }

  await change($, t => {
    const synced = infos.reduce((acc, info) => {
      const known = acc.agents.find(a => a.id === info.id)

      if (known === undefined || !isActive(known)) {
        return acc
      }

      const next = patch(acc, info.id, now, a => ({
        ...a,
        parentId: info.parentId ?? LEAD,
        model: info.model ?? a.model,
        tokens: info.tokenCount || a.tokens,
      }))
      const ended: Status | null = info.taskStatus === 'failed' ? 'failed' : info.taskStatus === 'killed' ? 'stopped' : null

      return ended === null
        ? next
        : log(finish(next, info.id, now, ended, ''), { at: now, name: known.name, kind: ended, text: known.task })
    }, t)

    return settle(synced, now)
  })
}

const LOG_WORD: Record<LogKind, { word: string; color: string }> = {
  spawn: { word: 'lancé', color: 'inactive' },
  done: { word: 'terminé', color: 'success' },
  failed: { word: 'échec', color: 'error' },
  stopped: { word: 'arrêté', color: 'warning' },
  error: { word: 'erreur', color: 'error' },
}

const clock = (at: number) => {
  const d = new Date(at)

  return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':')
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'equipe-panneau', description: "Ouvrir le panneau de l'équipe d'agents" })

    // Après un redémarrage, ce qui était « en cours » et que l'application ne connaît plus est arrêté.
    try {
      const alive = new Set((await $.agent.list()).filter(i => i.taskStatus === 'running').map(i => i.id))
      const now = await timeNow($)

      await change($, t => ({
        ...t,
        agents: t.agents.map(a =>
          isActive(a) && !alive.has(a.id)
            ? { ...a, status: a.id === LEAD ? ('done' as const) : ('stopped' as const), endedAt: now, active: [] }
            : a,
        ),
      }))
    } catch {
      // Pas de liste : on garde l'état connu.
    }

    $.clock.every(POLL_MS, () => {
      void sync($).catch(() => undefined)
    })

    return next(e)
  })

  // /clear commence une autre conversation : l'équipe repart de zéro.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      await change($, () => EMPTY)
    }

    return next(e)
  })

  // ---------- ouvrir le panneau ----------

  on('command.run', { command: 'equipe-panneau' }, async $ => {
    await openPane($)

    return { text: "Panneau de l'équipe ouvert." }
  })

  // Le skill ouvre le panneau, qu'il soit tapé (/equipe) ou chargé par Claude.
  const isSkill = (name: string) => /^(equipe:)?equipe$/.test(name)
  const isOff = (args: string | undefined) => /^\s*(off|stop|arr[eê]te)\b/i.test(args ?? '')

  on('command.run', async ($, e, next) => {
    if (isSkill(e.command) && !isOff(e.args)) {
      await openPane($).catch(() => undefined)
    }

    return next(e)
  })

  // ---------- suivre les agents ----------

  on('turn.start', async ($, e, next) => {
    const now = await timeNow($)
    const model = e.agentId === undefined ? await $.session.model().catch(() => undefined) : undefined

    await change($, t => begin(t, e.agentId ?? LEAD, now, e.text, model))

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const now = await timeNow($)
    const id = e.agentId ?? LEAD
    const status: Status = e.reason === 'answer' ? 'done' : e.reason === 'aborted' ? 'stopped' : 'failed'

    await change($, before => {
      // Les tokens comptent quelle que soit la fin du tour.
      const t = charge(before, id, now, e.usage)
      const waiting = e.reason === 'answer' ? suspend(t, id, now) : null

      if (waiting !== null) {
        return waiting
      }

      const ended = finish(t, id, now, status, e.answer)

      // La fin normale d'un tour du lead n'est pas un événement de l'équipe.
      return id === LEAD && status === 'done'
        ? ended
        : log(ended, { at: now, name: nameOf(t, id), kind: status === 'done' ? 'done' : status === 'failed' ? 'failed' : 'stopped', text: t.agents.find(a => a.id === id)?.task ?? '' })
    })

    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    const id = started.deny === undefined ? started.agentId : undefined

    if (id !== undefined) {
      const now = await timeNow($)
      const name = shortName(e.subagentType)

      await change($, t =>
        log(
          patch(t, id, now, a => ({
            ...a,
            name,
            parentId: e.parentAgentId ?? LEAD,
            model: started.model ?? a.model,
            task: e.description,
          })),
          { at: now, name, kind: 'spawn', text: `par ${nameOf(t, e.parentAgentId ?? LEAD)} · ${e.description}` },
        ),
      )
    }

    return started
  })

  on('tool.call', async ($, e, next) => {
    const id = e.agentId ?? LEAD
    const label = describeCall(e.tool, e as unknown as Record<string, unknown>)

    if (e.tool === 'Skill' && isSkill(e.skill) && !isOff(e.args)) {
      await openPane($).catch(() => undefined)
    }

    const since = await timeNow($)

    await change($, t => callStarts(t, id, since, { id: e.tool_use_id, label, since, isAgent: e.tool === 'Agent' }))

    try {
      const ran = await next(e)

      if (ran.deny !== undefined || ran.isError === true) {
        const at = await timeNow($)

        await change($, t => log(t, { at, name: nameOf(t, id), kind: 'error', text: label }))
      }

      return ran
    } finally {
      const ended = await timeNow($)

      await change($, t => callEnds(t, id, ended, e.tool_use_id))
    }
  })

  // ---------- le panneau ----------

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const t = await read($, team)
    const { Box, Button, Text } = $.ui.resolve(e)
    const ended = t.agents.filter(a => a.id !== LEAD && !isActive(a)).sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
    const hidden = new Set(ended.slice(KEPT).map(a => a.id))
    const now = await timeNow($)
    const rows = visibleRows({ ...t, agents: t.agents.filter(a => !hidden.has(a.id)) }, now)
    const models = shares(byModel(t))
    const working = t.agents.filter(a => a.id !== LEAD && a.status === 'running').length

    /** Le nom des agents que celui-ci attend, s'il ne fait rien d'autre. */
    const waitsFor = (a: Agent) => {
      const children = activeChildren(t.agents, a.id)
      const isIdle = a.status === 'waiting' || (a.active.length > 0 && a.active.every(c => c.isAgent))

      return children.length > 0 && isIdle ? children.map(c => c.name).join(', ') : null
    }

    const view = async (a: Agent) => {
      const shown = await $.ui.view(a.id === LEAD ? {} : { agentId: a.id })

      if (shown.deny !== undefined) {
        $.ui.toast(`Conversation de ${a.name} indisponible.`)
      }
    }

    const fold = (a: Agent, value: boolean) => change($, s => setOpen(s, a.id, value))

    /** Un agent replié tient sur une ligne, entièrement cliquable. */
    const line = ({ agent: a, hidden: below }: Row) => {
      const s = STATUS[a.status]
      const tokens = shownTokens(a)
      const figures = [tokens === null ? null : count(tokens), duration((a.endedAt ?? now) - a.startedAt)].filter(Boolean).join(' · ')
      const extra = below > 0 ? ` +${below}` : ''
      const task = a.task.replace(/\s+/g, ' ')
      const label = [`▸ ${s.icon} ${a.name}${extra}`, task, tokens === null ? null : `${count(tokens)} tokens`, duration((a.endedAt ?? now) - a.startedAt)]
        .filter(Boolean)
        .join(' · ')

      return (
        <Button key={`fold-${a.id}`} plain label={label} onPress={() => fold(a, true)}>
          <Box flexDirection="row" justifyContent="space-between" columnGap={2} width="100%">
            <Box flexGrow={1} flexShrink={1} minWidth={0}>
              <Text wrap="truncate-end">
                <Text dimColor>▸</Text> <Text color={s.color}>{s.icon}</Text> <Text color={colorOf(a.name)}>{a.name}</Text>
                <Text dimColor>
                  {extra} {task}
                </Text>
              </Text>
            </Box>
            <Box flexShrink={0}>
              <Text dimColor tabular>
                {figures}
              </Text>
            </Box>
          </Box>
        </Button>
      )
    }

    const body = (a: Agent) => {
      const model = modelName(a.model)
      const tokens = shownTokens(a)

      if (e.surface === 'desktop' || e.surface === 'terminal') {
        const { Client } = $.ui.resolve(e)

        return <Client key={`card-${a.id}`} module="./card.tsx" width="100%" props={{ agent: a, model, tokens, waitsFor: waitsFor(a) }} />
      }

      // Sans Client (téléphone, VS Code), les mêmes faits, sans mouvement ni chronomètre.
      const s = STATUS[a.status]

      return (
        <Box flexDirection="column">
          <Text>
            <Text color={s.color}>{s.icon}</Text> <Text color={colorOf(a.name)}>{a.name}</Text>
            <Text dimColor>
              {' '}
              {model} · {s.word}
              {a.endedAt !== null && ` · ${duration(a.endedAt - a.startedAt)}`}
              {tokens !== null && ` · ${count(tokens)} tokens`}
            </Text>
          </Text>
          <Text>{a.task}</Text>
        </Box>
      )
    }

    const link = (a: Agent) => {
      if (a.id === LEAD || (e.surface !== 'desktop' && e.surface !== 'terminal')) {
        return null
      }

      const { Client } = $.ui.resolve(e)
      const parent = t.agents.some(p => p.id === a.parentId) ? nameOf(t, a.parentId ?? LEAD) : 'lead'

      return (
        <Client
          key={`link-${a.id}`}
          module="./link.tsx"
          width="100%"
          height={1}
          props={{ color: colorOf(a.name), label: `délégué par ${parent}`, sentAt: a.startedAt, returnedAt: a.status === 'done' ? a.endedAt : null }}
        />
      )
    }

    if (t.agents.length === 0) {
      return (
        <Box flexDirection="column" rowGap={1}>
          <Text>Aucun agent pour le moment.</Text>
          <Text dimColor>Tape /equipe suivi d’une tâche : les agents apparaîtront ici dès leur lancement.</Text>
        </Box>
      )
    }

    return (
      <Box flexDirection="column" rowGap={1}>
        <Box flexDirection="column">
          <Text dimColor>
            {working === 0 ? 'Aucun sous-agent au travail' : `${working} ${working > 1 ? 'sous-agents' : 'sous-agent'} au travail`}
            {ended.length > 0 && ` · ${ended.length} ${ended.length > 1 ? 'finis' : 'fini'}`}
          </Text>
          {models.length > 0 && (
            <Box flexDirection="row" width="100%" height={e.surface === 'terminal' ? 1 : 0.3}>
              {models.map(m => (
                <Box key={`share-${m.name}`} width={`${m.percent}%`} height={e.surface === 'terminal' ? 1 : 0.3} backgroundColor={modelColor(m.name)} />
              ))}
            </Box>
          )}
          {models.length > 0 && (
            <Box flexDirection="row" flexWrap="wrap" columnGap={3}>
              {models.map(m => (
                <Text tabular>
                  <Text color={modelColor(m.name)}>{m.name}</Text> {count(m.tokens)}
                </Text>
              ))}
            </Box>
          )}
        </Box>
        <Box flexDirection="column">
          {rows.map((row, i) => {
            const { agent, depth } = row
            // Les lignes repliées qui se suivent restent serrées ; le reste respire.
            const isSpaced = i > 0 && (row.isOpen || rows[i - 1]?.isOpen === true)

            return (
              <Box key={`row-${agent.id}`} flexDirection="column" marginLeft={Math.min(depth, 3) * 2} marginTop={isSpaced ? 1 : 0}>
                {!row.isOpen && line(row)}
                {row.isOpen && link(agent)}
                {row.isOpen && (
                  <Box
                    flexDirection="column"
                    borderStyle="round"
                    borderColor={agent.status === 'failed' ? 'error' : isActive(agent) ? colorOf(agent.name) : 'promptBorder'}
                    paddingX={1}
                  >
                    {body(agent)}
                    <Box flexDirection="row" justifyContent="flex-end" columnGap={2}>
                      <Button key={`fold-${agent.id}`} plain dimColor onPress={() => fold(agent, false)}>
                        Replier
                      </Button>
                      <Button key={`view-${agent.id}`} plain dimColor onPress={() => view(agent)}>
                        Voir la conversation
                      </Button>
                    </Box>
                  </Box>
                )}
              </Box>
            )
          })}
        </Box>
        {hidden.size > 0 && <Text dimColor>+ {hidden.size} plus anciens</Text>}
        <Box flexDirection="column">
          <Text weight="semibold">Derniers événements</Text>
          {t.log.length === 0 && <Text dimColor>Rien pour l’instant.</Text>}
          {[...t.log].reverse().map(l => (
            <Text wrap="truncate-end">
              <Text dimColor tabular>
                {clock(l.at)}
              </Text>{' '}
              <Text color={colorOf(l.name)}>{l.name}</Text> <Text color={LOG_WORD[l.kind].color}>{LOG_WORD[l.kind].word}</Text>
              <Text dimColor> {l.text}</Text>
            </Text>
          ))}
        </Box>
      </Box>
    )
  })
}
