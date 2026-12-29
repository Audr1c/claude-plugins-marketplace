// Tous les textes visibles du panneau, dans les deux langues. `FR` a le type de `EN` : un texte oublié est une erreur.
import type { Call, Lang } from '../types'

const pad = (n: number) => String(n).padStart(2, '0')
const seconds = (ms: number) => Math.max(0, Math.floor(ms / 1000))

/** « 7.1k » ou « 7,1 k ». */
const compact = (n: number, mark: string, space: string) => {
  if (n < 1000) {
    return String(Math.round(n))
  }

  // 999 600 s'écrirait « 1000 k ».
  return n < 999_500
    ? `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace('.', mark)}${space}k`
    : `${(n / 1_000_000).toFixed(1).replace('.', mark)}${space}M`
}

const EN = {
  paneTitle: 'Team',
  roles: {
    lead: 'Lead',
    'equipe:scout': 'Scout',
    'equipe:researcher': 'Researcher',
    'equipe:coder': 'Coder',
    'equipe:maker': 'Maker',
    'equipe:writer': 'Writer',
    'equipe:ghostwriter': 'Ghostwriter',
    'equipe:checker': 'Checker',
    'equipe:critic': 'Critic',
  },
  status: { running: 'Running', waiting: 'Waiting', done: 'Done', failed: 'Failed', stopped: 'Stopped' },
  log: { spawn: 'Launched', done: 'Done', failed: 'Failed', stopped: 'Stopped', error: 'Error' },
  phase: { thinking: 'Thinking', text: 'Writing', tool: 'Preparing a call' },
  otherModel: 'Other',

  count: (n: number) => compact(n, '.', ''),
  duration: (ms: number) => {
    const s = seconds(ms)

    if (s < 60) {
      return `${s}s`
    }

    return s < 3600 ? `${Math.floor(s / 60)}m ${pad(s % 60)}s` : `${Math.floor(s / 3600)}h ${pad(Math.floor((s % 3600) / 60))}m`
  },
  percent: (n: number) => `${n}%`,

  waitingFor: (names: string) => `Waiting for ${names}`,
  waitingForModel: 'Waiting for the model',
  quiet: (since: string) => `No sign for ${since}`,
  by: (name: string) => `by ${name}`,
  delegatedBy: (name: string) => `delegated by ${name}`,
  tokens: (count: string) => `${count} tokens`,
  calls: (n: number) => `${n} ${n > 1 ? 'calls' : 'call'}`,
  written: (count: string) => `${count} written`,
  readTokens: (count: string) => `${count} read`,
  reread: (count: string) => `${count} re-read`,
  sameFailure: (n: number, label: string) => `Same failure ${n} times: ${label}`,
  files: (n: number) => `${n} ${n > 1 ? 'files' : 'file'}`,
  context: 'Context',
  collapse: 'Collapse',
  view: 'View conversation',
  arrowAlt: 'Up arrow',
  glassesAlt: 'Glasses',
  unavailable: (name: string) => `${name}: conversation unavailable.`,
  lastMinute: (parts: string) => `Last minute: ${parts}`,
  tokensWritten: (count: string) => `${count} tokens written`,
  tokensRead: (count: string) => `${count} read`,
  toolCalls: (n: number) => `${n} ${n > 1 ? 'tool calls' : 'tool call'}`,
  timeline: 'Timeline',
  trackAlt: (name: string) => `Timeline of ${name}`,
  older: 'Older',
  newer: 'Newer',
  range: (from: number, to: number, total: number) => `${from}-${to} of ${total}`,
  noAgent: 'No agents yet.',
  noAgentHint: 'Type /equipe followed by a task: agents will show up here as soon as they start.',
  working: (n: number) => (n === 0 ? 'No subagents working' : `${n} ${n > 1 ? 'subagents' : 'subagent'} working`),
  finished: (n: number) => `${n} finished`,
  olderHidden: (n: number) => `+ ${n} older`,
  recentEvents: 'Recent events',
  noEvent: 'Nothing yet.',

  commands: {
    add: { description: 'Add a member to your team', hint: 'member description' },
    lang: { description: 'Choose the language of the panel', hint: 'en|fr' },
    panel: { description: 'Open the team panel' },
    off: { description: 'Stop team mode' },
    color: { description: 'Change the colors of your team', hint: '<role> <color|default> | reset' },
    update: { description: 'Check for updates of the plugin', hint: 'install|on|off' },
  },
  update: {
    newVersion: (latest: string, current: string) => `equipe ${latest} is available (you have ${current}).`,
    toast: (what: string) => `${what} See /equipe panel.`,
    how: 'Run this command in a terminal, then /reload-plugins here:',
    copy: 'Copy the command',
    copied: 'Copied. Paste it in a terminal.',
    copyFailed: (command: string) => `Could not copy. Command: ${command}`,
    check: 'Check for updates',
    searching: 'Checking for updates…',
    checking: 'checking…',
    checkedAgo: (d: string) => `checked ${d} ago`,
    checkedNow: 'checked just now',
    never: 'not checked yet',
    isUpToDate: 'up to date',
    isAvailable: (v: string) => `${v} available`,
    checkFailed: 'check failed (offline?)',
    checkFailedToast: 'equipe: check failed (offline?)',
    upToDate: 'equipe: no newer version found.',
    off: 'Update check off. /equipe-update on turns it back on.',
    on: 'Update check on: once a day, the version number is read on GitHub.',
    notSaved: 'The setting could not be saved.',
    updateTo: (v: string) => `Update to ${v}`,
    installing: (v: string) => `Installing equipe ${v}…`,
    installed: (v: string) => `equipe ${v} installed. Type /reload-plugins to use it.`,
    installFailed: (why: string) => `Update failed: ${why}`,
    already: 'An update is already being installed.',
    localCopy: 'This copy does not come from the marketplace (local folder): update it there.',
    installHow: '/equipe-update install installs it. Or run in a terminal:',
    noClaude: '`claude` was not found on the PATH',
    tooLong: 'the command took too long',
    notInstalled: 'no installation found for this project',
    stillOld: 'the marketplace has no newer version yet',
    help: 'Usage: /equipe-update [install|on|off]',
  },
  colors: 'Colors',
  close: 'Close',
  byDefault: 'Default',
  resetColors: 'Reset all colors',
  moreMembers: (n: number) => `+ ${n} more: use /equipe-color`,
  colorSet: (name: string, color: string) => `${name}: ${color}.`,
  colorDefault: (name: string) => `${name}: default color.`,
  colorsReset: 'All colors are back to default.',
  faintColor: 'It is hard to read on a light or dark background.',
  unknownRole: (typed: string) => `Unknown role: ${typed}. Example: /equipe-color coder blue`,
  unknownColor: (typed: string) => `Unknown color: ${typed}. Use #RRGGBB, #RGB or a name such as blue.`,
  colorHelp: 'Usage: /equipe-color <role> <color|default>, or /equipe-color reset',
  addHelp: 'Describe the member you want, for example: /equipe-add a translator who checks technical terms',
  sendFailed: (args: string) => `The command could not be sent. Type /equipe ${args}`,
  paneOpened: 'Team panel opened.',
  langSet: 'Language: English. /equipe lang fr passe en français.',
  langUnknown: (lang: string) => `Unknown language: ${lang}. Available: /equipe lang en | fr.`,

  calling: {
    delegate: (name: string) => `Delegates to ${name || 'an agent'}`,
    said: (text: string) => text,
    run: (program: string) => `Runs ${program || 'a command'}`,
    read: (file: string) => `Reads ${file}`,
    edit: (file: string) => `Edits ${file}`,
    write: (file: string) => `Writes ${file}`,
    search: (pattern: string) => `Searches for ${pattern}`,
    web: (query: string) => `Searches the web: ${query}`,
    fetch: (domain: string) => `Visits ${domain || 'a page'}`,
    tool: (name: string) => name,
  } satisfies Record<Call['kind'], (arg: string) => string>,
}

const FR: typeof EN = {
  paneTitle: 'Équipe',
  roles: {
    lead: 'Lead',
    'equipe:scout': 'Éclaireur',
    'equipe:researcher': 'Chercheur',
    'equipe:coder': 'Codeur',
    'equipe:maker': 'Artisan',
    'equipe:writer': 'Plume',
    'equipe:ghostwriter': 'Prête-plume',
    'equipe:checker': 'Contrôleur',
    'equipe:critic': 'Critique',
  },
  status: { running: 'En cours', waiting: 'En attente', done: 'Terminé', failed: 'Échec', stopped: 'Arrêté' },
  log: { spawn: 'Lancé', done: 'Terminé', failed: 'Échec', stopped: 'Arrêté', error: 'Erreur' },
  phase: { thinking: 'Réfléchit', text: 'Rédige', tool: 'Prépare un appel' },
  otherModel: 'Autre',

  count: n => compact(n, ',', ' '),
  duration: ms => {
    const s = seconds(ms)

    if (s < 60) {
      return `${s} s`
    }

    return s < 3600 ? `${Math.floor(s / 60)} min ${pad(s % 60)}` : `${Math.floor(s / 3600)} h ${pad(Math.floor((s % 3600) / 60))}`
  },
  percent: n => `${n} %`,

  waitingFor: names => `Attend ${names}`,
  waitingForModel: 'Attend le modèle',
  quiet: since => `Aucun signe depuis ${since}`,
  by: name => `par ${name}`,
  delegatedBy: name => `délégué par ${name}`,
  tokens: count => `${count} tokens`,
  calls: n => `${n} ${n > 1 ? 'appels' : 'appel'}`,
  written: count => `${count} écrits`,
  readTokens: count => `${count} lus`,
  reread: count => `${count} relus`,
  sameFailure: (n, label) => `Même échec ${n} fois : ${label}`,
  files: n => `${n} ${n > 1 ? 'fichiers' : 'fichier'}`,
  context: 'Contexte',
  collapse: 'Replier',
  view: 'Voir la conversation',
  arrowAlt: 'Flèche vers le haut',
  glassesAlt: 'Lunettes',
  unavailable: name => `Conversation de ${name} indisponible.`,
  lastMinute: parts => `Dernière minute : ${parts}`,
  tokensWritten: count => `${count} tokens écrits`,
  tokensRead: count => `${count} lus`,
  toolCalls: n => `${n} ${n > 1 ? "appels d'outils" : "appel d'outil"}`,
  timeline: 'Frise',
  trackAlt: name => `Frise de ${name}`,
  older: 'Plus anciens',
  newer: 'Plus récents',
  range: (from, to, total) => `${from}-${to} sur ${total}`,
  noAgent: 'Aucun agent pour le moment.',
  noAgentHint: 'Tape /equipe suivi d’une tâche : les agents apparaîtront ici dès leur lancement.',
  working: n => (n === 0 ? 'Aucun sous-agent au travail' : `${n} ${n > 1 ? 'sous-agents' : 'sous-agent'} au travail`),
  finished: n => `${n} ${n > 1 ? 'finis' : 'fini'}`,
  olderHidden: n => `+ ${n} plus anciens`,
  recentEvents: 'Derniers événements',
  noEvent: 'Rien pour l’instant.',

  commands: {
    add: { description: 'Ajouter un membre à ton équipe', hint: 'description du membre' },
    lang: { description: 'Choisir la langue du panneau', hint: 'en|fr' },
    panel: { description: "Ouvrir le panneau de l'équipe" },
    off: { description: 'Arrêter le mode équipe' },
    color: { description: 'Changer les couleurs de ton équipe', hint: '<rôle> <couleur|default> | reset' },
    update: { description: 'Vérifier les mises à jour du plugin', hint: 'install|on|off' },
  },
  update: {
    newVersion: (latest, current) => `equipe ${latest} est disponible (tu as la ${current}).`,
    toast: what => `${what} Voir /equipe panel.`,
    how: 'Lance cette commande dans un terminal, puis /reload-plugins ici :',
    copy: 'Copier la commande',
    copied: 'Copiée. Colle-la dans un terminal.',
    copyFailed: command => `Copie impossible. Commande : ${command}`,
    check: 'Vérifier les mises à jour',
    searching: 'Recherche de mises à jour…',
    checking: 'vérification…',
    checkedAgo: d => `vérifié il y a ${d}`,
    checkedNow: "vérifié à l'instant",
    never: 'pas encore vérifié',
    isUpToDate: 'à jour',
    isAvailable: v => `${v} disponible`,
    checkFailed: 'échec de la vérification (hors ligne ?)',
    checkFailedToast: 'equipe : échec de la vérification (hors ligne ?)',
    upToDate: 'equipe : pas de version plus récente trouvée.',
    off: 'Recherche de mises à jour coupée. /equipe-update on la remet.',
    on: 'Recherche de mises à jour active : une fois par jour, le numéro de version est lu sur GitHub.',
    notSaved: "Le réglage n'a pas pu être gardé.",
    updateTo: v => `Mettre à jour vers ${v}`,
    installing: v => `Installation de equipe ${v}…`,
    installed: v => `equipe ${v} installée. Tape /reload-plugins pour l'utiliser.`,
    installFailed: why => `Échec de la mise à jour : ${why}`,
    already: 'Une mise à jour est déjà en cours.',
    localCopy: 'Cette copie ne vient pas de la marketplace (dossier local) : mets-la à jour là.',
    installHow: "/equipe-update install l'installe. Ou lance dans un terminal :",
    noClaude: '`claude` est introuvable dans le PATH',
    tooLong: 'la commande a pris trop de temps',
    notInstalled: 'aucune installation trouvée pour ce projet',
    stillOld: "la marketplace n'a pas encore de version plus récente",
    help: 'Usage : /equipe-update [install|on|off]',
  },
  colors: 'Couleurs',
  close: 'Fermer',
  byDefault: 'Par défaut',
  resetColors: 'Tout remettre par défaut',
  moreMembers: n => `+ ${n} autres : passe par /equipe-color`,
  colorSet: (name, color) => `${name} : ${color}.`,
  colorDefault: name => `${name} : couleur par défaut.`,
  colorsReset: 'Toutes les couleurs sont revenues par défaut.',
  faintColor: 'Elle se lira mal sur fond clair ou sombre.',
  unknownRole: typed => `Rôle inconnu : ${typed}. Exemple : /equipe-color codeur bleu`,
  unknownColor: typed => `Couleur inconnue : ${typed}. Écris #RRGGBB, #RGB ou un nom comme bleu.`,
  colorHelp: 'Usage : /equipe-color <rôle> <couleur|default>, ou /equipe-color reset',
  addHelp: 'Décris le membre voulu, par exemple : /equipe-add un traducteur qui vérifie les termes techniques',
  sendFailed: args => `La commande n’a pas pu partir. Tape /equipe ${args}`,
  paneOpened: "Panneau de l'équipe ouvert.",
  langSet: 'Langue : français. /equipe lang en switches to English.',
  langUnknown: lang => `Langue inconnue : ${lang}. Disponibles : /equipe lang en | fr.`,

  calling: {
    delegate: name => `Délègue à ${name || 'un agent'}`,
    said: text => text,
    run: program => `Lance ${program || 'une commande'}`,
    read: file => `Lit ${file}`,
    edit: file => `Modifie ${file}`,
    write: file => `Écrit ${file}`,
    search: pattern => `Cherche ${pattern}`,
    web: query => `Cherche sur le web : ${query}`,
    fetch: domain => `Consulte ${domain || 'une page'}`,
    tool: name => name,
  },
}

export const LOCALES: Record<Lang, typeof EN> = { en: EN, fr: FR }

export const isLang = (v: unknown): v is Lang => v === 'en' || v === 'fr'
