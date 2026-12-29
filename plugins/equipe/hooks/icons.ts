// Icônes des boutons : Tabler Icons, licence MIT.

// Gris fixe : le SVG est une image isolée, `currentColor` n'y est pas hérité.
const icon = (paths: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8A8A8A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`

/** `settings` */
export const SETTINGS = icon(
  '<path d="M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065z"/><path d="M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0"/>',
)

/** `palette` */
export const PALETTE = icon(
  '<path d="M12 21a9 9 0 0 1 0 -18c4.97 0 9 3.582 9 8c0 1.06 -.474 2.078 -1.318 2.828c-.844 .75 -1.989 1.172 -3.182 1.172h-2.5a2 2 0 0 0 -1 3.75a1.3 1.3 0 0 1 -1 2.25"/><path d="M7.5 10.5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M11 7.5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M14.5 10.5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/>',
)

/** Un carré de couleur ; choisi, il est encadré et coché. Le cadre est gris : il se voit sur fond clair comme sombre. */
export const swatch = (color: string, isChosen: boolean) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20">${
    isChosen
      ? `<rect x="1" y="1" width="18" height="18" rx="5" fill="none" stroke="#8A8A8A" stroke-width="2"/><rect x="4" y="4" width="12" height="12" rx="3" fill="${color}"/><path d="M6.5 10l2.5 2.5l4.5 -5" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
      : `<rect x="2" y="2" width="16" height="16" rx="4" fill="${color}"/>`
  }</svg>`

/** `chevron-up` */
export const CHEVRON_UP = icon('<path d="M6 15l6 -6l6 6"/>')

/** `chevron-down` */
export const CHEVRON_DOWN = icon('<path d="M6 9l6 6l6 -6"/>')

/** Le balai. */
export const BROOM = icon(
  '<path d="M20 4l-7 7"/><path d="M10 8l6 6"/><path d="M10 8c-1.5 2.5 -4 3.8 -7 4c1.5 4 5 7.500 9 9c2 -2 3.5 -4.500 4 -7"/><path d="M7 16l2.500 -2.500"/><path d="M10 19l2.500 -3"/>',
)

/** `eyeglass-2` */
export const GLASSES = icon(
  '<path d="M8 4h-2l-3 10v2.5"/><path d="M16 4h2l3 10v2.5"/><path d="M10 16l4 0"/><path d="M17.5 16.5m-3.5 0a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0"/><path d="M6.5 16.5m-3.5 0a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0"/>',
)
