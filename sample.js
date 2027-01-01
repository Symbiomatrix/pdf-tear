// The sample notebook: five drawn pages, so the page works before any PDF is opened. Units: mm.
const SAMPLE = (() => {
  const W = 160, H = 220, F = "'Playpen Sans Hebrew',Assistant,Arial,sans-serif";
  const sea = '#1d7f8c', sand = '#f3cf86', land = '#7fae4e', ink = '#1f1b16', red = '#c92f24';
  const text = (c, s, x, y, size, col = ink, bold, al = 'right') => {
    c.fillStyle = col; c.font = `${bold ? 700 : 400} ${size}px ${F}`; c.textAlign = al; c.direction = 'rtl'; c.fillText(s, x, y);
  };
  const blob = (c, pts, col) => { // smooth closed shape
    c.beginPath(); const n = pts.length, m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    c.moveTo(...m(pts[n - 1], pts[0]));
    pts.forEach((p, i) => c.quadraticCurveTo(...p, ...m(p, pts[(i + 1) % n])));
    c.fillStyle = col; c.fill();
  };
  const waves = (c, w, h, col) => {
    c.strokeStyle = col; c.lineWidth = .8; c.lineCap = 'round';
    for (let y = 12, r = 0; y < h; y += 17, r++) for (let x = r % 2 ? 6 : 24; x < w; x += 37) {
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 3, y - 3, x + 6, y); c.quadraticCurveTo(x + 9, y + 3, x + 12, y); c.stroke();
    }
  };
  const palm = (c, x, y, k) => {
    c.save(); c.translate(x, y); c.scale(k, k); c.lineCap = 'round';
    c.strokeStyle = '#8a5a2b'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(3, -10, 1, -19); c.stroke();
    c.strokeStyle = '#2f6b3a'; c.lineWidth = 3;
    for (const [a, b, d, e] of [[-6, -26, -12, -17], [8, -27, 14, -18], [-3, -30, -9, -28], [6, -31, 11, -28], [-8, -20, -9, -12]]) { c.beginPath(); c.moveTo(1, -19); c.quadraticCurveTo(a, b, d, e); c.stroke(); }
    c.restore();
  };
  const boat = (c, x, y, k) => {
    c.save(); c.translate(x, y); c.scale(k, k);
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(-2, -3); c.lineTo(-2, -36); c.lineTo(-24, -3); c.fill();
    c.fillStyle = '#e9e2d4'; c.beginPath(); c.moveTo(2, -3); c.lineTo(2, -30); c.lineTo(18, -3); c.fill();
    c.fillStyle = red; c.beginPath(); c.moveTo(-28, 0); c.lineTo(26, 0); c.quadraticCurveTo(20, 13, 10, 13); c.lineTo(-14, 13); c.quadraticCurveTo(-24, 11, -28, 0); c.fill();
    c.restore();
  };
  // one island across two pages: they line up when the sheets lie side by side
  const map = (c, off) => {
    c.save(); c.translate(-off, 0);
    c.fillStyle = sea; c.fillRect(0, 0, 320, H); waves(c, 320, H, '#5fb0b8');
    const isle = [[60, 40], [120, 22], [180, 40], [250, 28], [290, 80], [276, 150], [220, 192], [160, 176], [100, 200], [44, 160], [30, 96]];
    blob(c, isle.map(([x, y]) => [160 + (x - 160) * 1.09, 110 + (y - 110) * 1.1]), sand); blob(c, isle, land);
    blob(c, [[120, 70], [160, 60], [205, 74], [210, 112], [165, 124], [118, 108]], '#4f9fb0');
    c.fillStyle = '#6b5a4a'; for (const [x, y, k] of [[238, 74, 1], [256, 84, .8], [70, 92, .9]]) { c.beginPath(); c.moveTo(x - 15 * k, y + 14 * k); c.lineTo(x, y - 14 * k); c.lineTo(x + 15 * k, y + 14 * k); c.fill(); }
    c.fillStyle = '#fff'; for (const [x, y, k] of [[238, 74, 1], [256, 84, .8], [70, 92, .9]]) { c.beginPath(); c.moveTo(x - 5 * k, y - 4.7 * k); c.lineTo(x, y - 14 * k); c.lineTo(x + 5 * k, y - 4.7 * k); c.lineTo(x, y - 2 * k); c.fill(); }
    palm(c, 96, 168, 1); palm(c, 112, 174, .8); palm(c, 232, 158, 1); palm(c, 60, 132, .8);
    text(c, 'האגם', 193, 98, 9, '#fff', 1); text(c, 'חוף הסירות', 118, 194, 7.5, ink, 1); text(c, 'הר השלג', 268, 106, 7.5, ink, 1);
    c.strokeStyle = red; c.lineWidth = 3.2; c.lineCap = 'round'; c.beginPath(); c.moveTo(250, 128); c.lineTo(262, 140); c.moveTo(262, 128); c.lineTo(250, 140); c.stroke();
    boat(c, 34, 200, .5);
    c.restore();
  };
  const pages = [
    c => {
      c.fillStyle = '#8fd0cf'; c.fillRect(0, 0, W, H);
      c.fillStyle = '#ffe08a'; c.beginPath(); c.arc(116, 104, 25, 0, 7); c.fill();
      blob(c, [[-20, 150], [20, 118], [60, 126], [96, 150], [60, 170], [0, 170]], sand); palm(c, 26, 132, 1.5); palm(c, 48, 134, 1.1);
      c.fillStyle = sea; c.fillRect(0, 144, W, H - 144); c.save(); c.translate(0, 146); waves(c, W, H - 146, '#5fb0b8'); c.restore();
      boat(c, 102, 176, 1.15);
      text(c, 'מפת האוצר', W - 14, 36, 23, ink, 1); text(c, 'מחברת לדוגמה', W - 14, 52, 11);
    },
    c => {
      text(c, 'איך זה עובד', W - 14, 34, 18, red, 1);
      [['מדפדפים', 'מחליקים עם האצבע לרוחב'], ['תולשים', 'מושכים את הדף למטה'], ['מסדרים', 'גוררים דפים על השולחן'], ['מציירים', 'בוחרים עט ומציירים על כל דף'], ['מסובבים', 'שתי אצבעות על דף תלוש'], ['מתקרבים', 'שתי אצבעות, או הקשה כפולה']]
        .forEach(([a, b], i) => { const y = 58 + i * 28; text(c, a, W - 14, y, 12.5, ink, 1); text(c, b, W - 14, y + 11, 8.5, '#5b5247'); });
    },
    c => map(c, 160),
    c => map(c, 0),
    c => {
      text(c, 'יומן הפלגה', W - 14, 28, 15, red, 1);
      c.strokeStyle = '#a9c9d6'; c.lineWidth = .5; for (let y = 46; y < H - 8; y += 12) { c.beginPath(); c.moveTo(10, y); c.lineTo(W - 10, y); c.stroke(); }
    }
  ];
  // half of a treasure route, drawn on page 4
  const route = [100, 158, 104, 146, 98, 134, 92, 128, 96, 118, 108, 122, 122, 130, 136, 134, 150, 132, 159, 130];
  return { n: pages.length, size: async () => ({ w: W, h: H }), paint: (i, c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); pages[i](c); }, route };
})();
if (typeof module !== 'undefined') module.exports = SAMPLE;
