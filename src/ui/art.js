// Painted trail-map art, lit from the upper left. Shared by the title screen and help.

/**
 * The poster. `sky` extends the sky above the peak (in poster units) so the title
 * screen has room for the sign; `fit` is the SVG preserveAspectRatio.
 */
let posterCount = 0;

export function posterSvg({ sky = 0, fit = 'xMidYMid meet' } = {}) {
  const id = `psky${posterCount++}`;
  const trees = [];
  for (let i = 0; i < 46; i++) {
    const x = ((i * 37.3) % 410) - 5;
    const y = 200 + ((i * 13) % 23);
    if (x > 168 && x < 236 && y < 214) continue; // keep the base area open
    trees.push({ x, y, h: 12 + ((i * 7) % 7), c: i % 3 ? '#24584a' : '#2f6e57' });
  }
  trees.sort((a, b) => a.y - b.y); // back to front
  const pines = trees.map(
    ({ x, y, h, c }) =>
      `<path d="M${x} ${y - h}L${x - h * 0.42} ${y}H${x + h * 0.42}Z" fill="${c}"/><path d="M${x} ${y - h}L${x - 2.6} ${y - h + 6}H${x + 2.6}Z" fill="#f4f7fb"/>`,
  );
  const towers = [0.15, 0.35, 0.55, 0.75].map((t) => {
    const x = 196 + 8 * t;
    const y = 212 - 152 * t;
    return `<path d="M${x} ${y}v7" stroke="#1d1a22" stroke-width="2"/>`;
  });
  return `<svg viewBox="0 ${-sky} 400 ${228 + sky}" preserveAspectRatio="${fit}" role="img" aria-label="A snowy mountain with green, blue and black trails and a red chairlift">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5e9fe2"/><stop offset="1" stop-color="#cfe5f7"/></linearGradient></defs>
    <rect x="-2000" y="${-sky}" width="4400" height="${228 + sky}" fill="url(#${id})"/>
    <circle cx="332" cy="46" r="20" fill="#fff6dc"/>
    <path d="M-2000 228V170L0 160L52 108L92 132L140 88L176 116L250 84L300 120L346 92L400 128L2400 170V228Z" fill="#b6cbe7"/>
    <path d="M140 88L176 116L160 130ZM250 84L300 120L270 132ZM346 92L400 128V150Z" fill="#9db6da"/>
    <path d="M14 228L118 120L148 136L210 40L262 108L292 96L400 204V228Z" fill="#f6f9fd"/>
    <path d="M210 40L262 108L292 96L400 204V228H246C236 170 226 104 210 40Z" fill="#c2cde7"/>
    <path d="M118 120L148 136L130 176C126 152 124 136 118 120Z" fill="#dbe3f2"/>
    <path d="M210 40L196 70L205 64L214 76Z" fill="#fff"/>
    <path d="M211 46C214 90 222 132 230 206" fill="none" stroke="#1d1a22" stroke-width="3.6" stroke-linecap="round"/>
    <path d="M206 52C182 86 206 116 178 146S146 186 166 208" fill="none" stroke="#2c6bd6" stroke-width="3.6" stroke-linecap="round"/>
    <path d="M146 138C118 158 170 172 128 192S96 214 120 222" fill="none" stroke="#2e8b4e" stroke-width="3.6" stroke-linecap="round"/>
    <path d="M196 212L204 60" stroke="#e03c31" stroke-width="2.4"/>
    ${towers.join('')}
    <path d="M-2000 212H0C80 204 140 210 200 214S330 206 400 212H2400V228H-2000Z" fill="#fbfdff"/>
    ${pines.join('')}
    <path d="M182 216h22v-9h-22z" fill="#8a5a3c"/><path d="M179 208L193 199L207 208Z" fill="#e03c31"/><path d="M186 205L193 200.5L200 205Z" fill="#fff"/>
    <path d="M190 216v-5h4v5z" fill="#3b2a20"/>
  </svg>`;
}

