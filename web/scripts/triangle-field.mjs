// Prints the four triangle-field tokens of styles.css (--tri-*): the 3안 sidebar panel's grounds
// (docs/design/direction.md 31.4 "Triangle field"), a field of equilateral triangles of side 64px
// in a fixed pattern, about 65% of the cells drawn, fading away from their corner. Drawn by us as
// SVG in a data URL; no picture is taken from anywhere. Run `node scripts/triangle-field.mjs` and
// paste its lines over the --tri-* tokens when the values change.

/** A deterministic pseudo-random sequence: the same field on every run. */
function sequence(seed) {
  let x = seed;
  return () => {
    x = (x * 9301 + 49297) % 233280;
    return x / 233280;
  };
}

function field({ width = 240, height, side = 64, color = '#5bbbff', max, seed, white = 0, up }) {
  const random = sequence(seed);
  const rowHeight = side * 0.866;
  let shapes = '';
  for (let row = 0; row * rowHeight < height; row++) {
    for (let column = -1; (column * side) / 2 < width + side; column++) {
      const x0 = (column * side) / 2 + (row % 2 ? side / 4 : 0);
      const y0 = row * rowHeight;
      const pointsUp = (column + row) % 2 === 0;
      const points = pointsUp
        ? [
            [x0, y0 + rowHeight],
            [x0 + side / 2, y0],
            [x0 + side, y0 + rowHeight],
          ]
        : [
            [x0, y0],
            [x0 + side, y0],
            [x0 + side / 2, y0 + rowHeight],
          ];
      const fade = 1 - y0 / height;
      if (random() < 0.35) continue;
      const opacity = (max * (0.25 + 0.75 * random()) * fade).toFixed(3);
      const fill = white && random() < white ? '#ffffff' : color;
      const list = points.map((point) => point.map((v) => v.toFixed(1)).join(',')).join(' ');
      shapes += `<polygon points='${list}' fill='${fill}' fill-opacity='${opacity}'/>`;
    }
  }
  // A foot field fades upward: the same drawing turned upside down.
  const body = up ? `<g transform='translate(0 ${height}) scale(1 -1)'>${shapes}</g>` : shapes;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}' viewBox='0 0 ${width} ${height}'>${body}</svg>`;
  return `url("data:image/svg+xml,${svg.replaceAll('#', '%23').replaceAll('<', '%3C').replaceAll('>', '%3E')}")`;
}

const FIELDS = {
  '--tri-light-top': { height: 300, max: 0.3, seed: 7, white: 0.3 },
  '--tri-light-foot': { height: 220, max: 0.18, seed: 19, white: 0.3, up: true },
  '--tri-dark-top': { height: 300, max: 0.16, seed: 7 },
  '--tri-dark-foot': { height: 220, max: 0.1, seed: 19, up: true },
};

for (const [name, options] of Object.entries(FIELDS)) {
  console.log(`  ${name}: ${field(options)};`);
}
