// Icônes des boutons : Tabler Icons, licence MIT.

// Gris fixe : le SVG est une image isolée, `currentColor` n'y est pas hérité.
const icon = (paths: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8A8A8A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`

/** `arrow-up` */
export const ARROW_UP = icon('<path d="M12 5l0 14"/><path d="M18 11l-6 -6"/><path d="M6 11l6 -6"/>')

/** `eyeglass-2` */
export const GLASSES = icon(
  '<path d="M8 4h-2l-3 10v2.5"/><path d="M16 4h2l3 10v2.5"/><path d="M10 16l4 0"/><path d="M17.5 16.5m-3.5 0a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0"/><path d="M6.5 16.5m-3.5 0a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0"/>',
)
