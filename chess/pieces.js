// Piece artwork, drawn on a 100×100 grid. `line` and `dot` parts are inner details.
const BASE = '<rect x="22" y="79" width="56" height="11" rx="3"/>';

const SHAPES = {
  p: `<path d="M41 44h18c0 16 6 25 11 35H30c5-10 11-19 11-35Z"/>
      <circle cx="50" cy="32" r="14"/>`,
  r: `<path d="M26 17h12v9h6v-9h12v9h6v-9h12v20l-8 6v25l6 11H28l6-11V43l-8-6Z"/>
      <path class="line" d="M35 43h30M35 67h30"/>`,
  n: `<path d="M31 79c-1-15 16-22 17-34-6 5-11 5-15 10-4 6-12 4-14-2-2-7 8-13 11-22 2-7 7-11 13-13l1-10 10 9c17 4 25 24 22 62Z"/>
      <path class="line" d="M59 27c8 9 10 24 9 41"/>
      <circle class="dot" cx="41" cy="31" r="3.2"/>`,
  b: `<path d="M40 60h20c0 9 6 13 11 19H29c5-6 11-10 11-19Z"/>
      <path d="M50 19c13 9 20 20 17 32-2 6-6 9-9 11H42c-3-2-7-5-9-11-3-12 4-23 17-32Z"/>
      <circle cx="50" cy="14" r="5.5"/>
      <path class="line" d="M50 33v18M42 42h16"/>`,
  q: `<path d="m22 32 14 17 2-26 12 23 12-23 2 26 14-17-8 35 4 12H26l4-12Z"/>
      <circle cx="21" cy="29" r="5"/><circle cx="38" cy="20" r="5"/>
      <circle cx="62" cy="20" r="5"/><circle cx="79" cy="29" r="5"/>
      <path class="line" d="M31 67h38"/>`,
  k: `<path d="M46 9h8v6h6v8h-6v10h-8V23h-6v-8h6Z"/>
      <path d="M50 38c5-11 28-12 28 5 0 11-9 16-10 24l4 12H28l4-12c-1-8-10-13-10-24 0-17 23-16 28-5Z"/>
      <path class="line" d="M32 67h36M50 40v26"/>`,
};

export const pieceSVG = (color, type, cls = '') =>
  `<svg class="pc pc-${color} ${cls}" viewBox="0 0 100 100" aria-hidden="true">${SHAPES[type]}${BASE}</svg>`;
