import { SceneLayers } from '../types/sketch';

const WIDTH = 1920;
const HEIGHT = 1080;
const SAFE_MAX_Y = 790;

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderGraphiteSketch(
  id: string,
  layers: SceneLayers
): { pngDataUrl: string; svgString: string } {
  const washes = Array.isArray(layers?.washes) ? layers.washes : [];
  const strokes = Array.isArray(layers?.strokes) ? layers.strokes : [];

  const washSvg = washes
    .map((w) => {
      const cx = Number.isFinite(w.cx) ? w.cx : 960;
      const cy = Math.min(SAFE_MAX_Y, Number.isFinite(w.cy) ? w.cy : 400);
      const rx = Math.max(4, Number.isFinite(w.rx) ? w.rx : 60);
      const ry = Math.max(4, Number.isFinite(w.ry) ? w.ry : 30);
      const rotation = Number.isFinite(w.rotation) ? w.rotation : 0;
      const opacity = Math.min(0.35, Math.max(0.03, w.opacity ?? 0.12));
      return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${rotation} ${cx} ${cy})" fill="#52525B" fill-opacity="${opacity.toFixed(3)}" />`;
    })
    .join('\n    ');

  const strokeSvg = strokes
    .filter((s) => s && typeof s.d === 'string' && s.d.trim().length > 0)
    .map((s) => {
      const width = Math.min(8, Math.max(0.8, s.width ?? 2));
      const opacity = Math.min(0.95, Math.max(0.15, s.opacity ?? 0.72));
      const dash = s.style === 'dashed' ? ' stroke-dasharray="10 6"' : '';
      return `<path d="${escapeXml(s.d)}" fill="none" stroke="#18181B" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="${opacity.toFixed(3)}"${dash} />`;
    })
    .join('\n    ');

  const svgString = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" data-sketch-id="${escapeXml(id)}">
  <rect x="0" y="0" width="${WIDTH}" height="${HEIGHT}" fill="#FFFFFF" />
  <g clip-path="url(#telop-safe-clip)">
    ${washSvg}
    ${strokeSvg}
  </g>
  <defs>
    <clipPath id="telop-safe-clip">
      <rect x="0" y="0" width="${WIDTH}" height="810" />
    </clipPath>
  </defs>
</svg>`;

  let pngDataUrl = '';

  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = WIDTH;
      canvas.height = HEIGHT;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, WIDTH, HEIGHT);

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, WIDTH, 810);
        ctx.clip();

        for (const w of washes) {
          const cx = Number.isFinite(w.cx) ? w.cx : 960;
          const cy = Math.min(SAFE_MAX_Y, Number.isFinite(w.cy) ? w.cy : 400);
          const rx = Math.max(4, Number.isFinite(w.rx) ? w.rx : 60);
          const ry = Math.max(4, Number.isFinite(w.ry) ? w.ry : 30);
          const rawRot = w.rotation ?? 0;
          const rotation = ((Number.isFinite(rawRot) ? rawRot : 0) * Math.PI) / 180;
          const opacity = Math.min(0.35, Math.max(0.03, w.opacity ?? 0.12));

          ctx.save();
          ctx.globalAlpha = opacity;
          ctx.fillStyle = '#52525B';
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx, ry, rotation, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        for (const s of strokes) {
          if (!s || typeof s.d !== 'string' || !s.d.trim()) continue;
          const width = Math.min(8, Math.max(0.8, s.width ?? 2));
          const opacity = Math.min(0.95, Math.max(0.15, s.opacity ?? 0.72));

          ctx.save();
          ctx.globalAlpha = opacity;
          ctx.strokeStyle = '#18181B';
          ctx.lineWidth = width;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (s.style === 'dashed') {
            ctx.setLineDash([10, 6]);
          }
          const p = new Path2D(s.d);
          ctx.stroke(p);
          ctx.restore();
        }

        ctx.restore();
        pngDataUrl = canvas.toDataURL('image/png');
      }
    } catch {
      pngDataUrl = '';
    }
  }

  if (!pngDataUrl) {
    const encoded = btoa(unescape(encodeURIComponent(svgString)));
    pngDataUrl = `data:image/svg+xml;base64,${encoded}`;
  }

  return { pngDataUrl, svgString };
}
