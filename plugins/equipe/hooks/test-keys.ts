// Pour les tests : un contrôle cliqué change de clé (`fresh.ts`), ils continuent de le désigner par son nom.

/** Vrai pour la clé `name` et pour ses suivantes, `name~1`, `name~2`… */
export const isKey = (key: unknown, name: string) => key === name || String(key).startsWith(`${name}~`)

/** La clé que porte aujourd'hui le bouton ou la liste `name` ; `name` s'il n'y en a pas. */
export const keyNow = async (ui: any, name: string): Promise<string> => {
  const drawn = [...(await ui.findAll({ type: 'Button' })), ...(await ui.findAll({ type: 'Select' }))]

  return drawn.map((x: any) => x.key ?? x.props.key).find((key: unknown) => isKey(key, name)) ?? name
}

/** Le même montage, dont `press`, `select` et `find` suivent les clés renouvelées. */
export const followKeys = (ui: any): any =>
  // Le montage est gelé : le mandataire part d'un objet vide, pas de lui.
  new Proxy({} as any, {
    get: (_, name) => {
      const value = ui[name]

      if (name === 'press' || name === 'select' || name === 'find') {
        return async (query: any) => ui[name](typeof query.key === 'string' ? { ...query, key: await keyNow(ui, query.key) } : query)
      }

      return typeof value === 'function' ? value.bind(ui) : value
    },
  })
