export interface SliceGridOptions {
  cols?: number;
  rows?: number;
  trimRatio?: number;
  outputWidth?: number;
  outputHeight?: number;
  reserveBottomMargin?: boolean;
  enforcePureWhite?: boolean;
  sharpenAmount?: number;
  contrastBoost?: number;
  removeBorderLines?: boolean;
}

export interface SlicedCellResult {
  cellIndex: number; // 1-based row-major index
  row: number;
  col: number;
  dataUrl: string;
  base64: string;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`画像の読み込みに失敗しました: ${src.slice(0, 80)}`));
    img.src = src;
  });
}

function applyPencilContrastAndPureWhite(
  data: Uint8ClampedArray,
  contrastBoost = 0.22,
  whiteThreshold = 234,
  enforcePureWhite = true
): void {
  const boost = Math.max(0, Math.min(0.6, contrastBoost));
  const gamma = 1 + boost * 0.9; // Darken mid-dark strokes gently for crisp graphite look

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];
    const minC = Math.min(r, g, b);

    if (enforcePureWhite && minC >= whiteThreshold) {
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      continue;
    }

    if (boost > 0) {
      // Gently deepen graphite lines (< 205) while lifting near-white haze toward 255
      const avg = (r + g + b) / 3;
      if (avg < 205) {
        const norm = avg / 205;
        const curved = Math.pow(norm, gamma) * 205;
        const factor = avg > 0 ? curved / avg : 1;
        r = Math.max(0, Math.min(255, Math.round(r * factor)));
        g = Math.max(0, Math.min(255, Math.round(g * factor)));
        b = Math.max(0, Math.min(255, Math.round(b * factor)));
      } else if (enforcePureWhite && avg >= 220) {
        const t = (avg - 220) / (whiteThreshold - 220);
        const lift = Math.min(1, Math.max(0, t));
        r = Math.round(r + (255 - r) * lift);
        g = Math.round(g + (255 - g) * lift);
        b = Math.round(b + (255 - b) * lift);
      }
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
    }
  }
}

/**
 * Strips residual straight dark grid border lines along the outer perimeter
 * of a cropped cell without erasing organic inner line strokes.
 */
function stripPerimeterBorderLines(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  dx: number,
  dy: number,
  drawW: number,
  drawH: number
): void {
  const band = Math.min(24, Math.max(10, Math.round(Math.min(drawW, drawH) * 0.025)));
  const xStart = Math.max(0, dx);
  const xEnd = Math.min(width - 1, dx + drawW - 1);
  const yStart = Math.max(0, dy);
  const yEnd = Math.min(height - 1, dy + drawH - 1);
  const spanW = Math.max(1, xEnd - xStart + 1);
  const spanH = Math.max(1, yEnd - yStart + 1);

  const isDark = (idx: number) => (data[idx] + data[idx + 1] + data[idx + 2]) / 3 < 205;
  const whitenPixel = (idx: number) => {
    data[idx] = 255;
    data[idx + 1] = 255;
    data[idx + 2] = 255;
  };

  // Top & bottom horizontal edge bands
  for (let offset = 0; offset < band; offset++) {
    for (const y of [yStart + offset, yEnd - offset]) {
      if (y < 0 || y >= height) continue;
      let darkCount = 0;
      for (let x = xStart; x <= xEnd; x++) {
        if (isDark((y * width + x) * 4)) darkCount++;
      }
      if (darkCount / spanW >= 0.38) {
        for (let x = xStart; x <= xEnd; x++) {
          whitenPixel((y * width + x) * 4);
        }
      }
    }
  }

  // Left & right vertical edge bands
  for (let offset = 0; offset < band; offset++) {
    for (const x of [xStart + offset, xEnd - offset]) {
      if (x < 0 || x >= width) continue;
      let darkCount = 0;
      for (let y = yStart; y <= yEnd; y++) {
        if (isDark((y * width + x) * 4)) darkCount++;
      }
      if (darkCount / spanH >= 0.38) {
        for (let y = yStart; y <= yEnd; y++) {
          whitenPixel((y * width + x) * 4);
        }
      }
    }
  }

  // Always clear outermost 4px frame edge cleanly to pure white
  const hardPad = 4;
  for (let y = yStart; y <= yEnd; y++) {
    const nearEdgeY = y < yStart + hardPad || y > yEnd - hardPad;
    for (let x = xStart; x <= xEnd; x++) {
      if (nearEdgeY || x < xStart + hardPad || x > xEnd - hardPad) {
        whitenPixel((y * width + x) * 4);
      }
    }
  }
}

function applySharpen(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  amount: number
): Uint8ClampedArray {
  const k = Math.max(0, Math.min(1, amount)) * 0.42;
  if (k <= 0) return src;

  const out = new Uint8ClampedArray(src.length);
  const centerWeight = 1 + 4 * k;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x * 4;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        out[idx] = src[idx];
        out[idx + 1] = src[idx + 1];
        out[idx + 2] = src[idx + 2];
        out[idx + 3] = 255;
        continue;
      }

      const up = idx - width * 4;
      const down = idx + width * 4;
      const left = idx - 4;
      const right = idx + 4;

      for (let c = 0; c < 3; c++) {
        const val =
          src[idx + c] * centerWeight -
          (src[up + c] + src[down + c] + src[left + c] + src[right + c]) * k;
        out[idx + c] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
      }
      out[idx + 3] = 255;
    }
  }

  return out;
}

function processCellRegionToCanvas(
  img: HTMLImageElement,
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  options: {
    outputWidth: number;
    outputHeight: number;
    reserveBottomMargin: boolean;
    enforcePureWhite: boolean;
    sharpenAmount: number;
    contrastBoost: number;
    removeBorderLines: boolean;
  }
): { dataUrl: string; base64: string } {
  const {
    outputWidth,
    outputHeight,
    reserveBottomMargin,
    enforcePureWhite,
    sharpenAmount,
    contrastBoost,
    removeBorderLines,
  } = options;

  const availW = Math.round(outputWidth * 0.94);
  const topOffset = Math.round(outputHeight * 0.02);
  const availH = reserveBottomMargin
    ? Math.round(outputHeight * 0.78)
    : Math.round(outputHeight * 0.96);

  const scale = Math.min(availW / sw, availH / sh);
  const drawW = Math.round(sw * scale);
  const drawH = Math.round(sh * scale);
  const dx = Math.round((outputWidth - drawW) / 2);
  const dy = topOffset + Math.round((availH - drawH) / 2);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outputWidth, outputHeight);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, drawW, drawH);

  const imgData = ctx.getImageData(0, 0, outputWidth, outputHeight);
  const pixels = imgData.data;

  if (removeBorderLines) {
    stripPerimeterBorderLines(pixels, outputWidth, outputHeight, dx, dy, drawW, drawH);
  }

  if (sharpenAmount > 0) {
    const sharpened = applySharpen(pixels, outputWidth, outputHeight, sharpenAmount);
    pixels.set(sharpened);
  }

  if (enforcePureWhite || contrastBoost > 0) {
    applyPencilContrastAndPureWhite(pixels, contrastBoost, 234, enforcePureWhite);
  }

  ctx.putImageData(imgData, 0, 0);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.93);
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  return { dataUrl, base64 };
}

function findCleanCellInnerBounds(
  srcData: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): { sx: number; sy: number; sw: number; sh: number } {
  const x0 = Math.max(0, Math.floor(rx));
  const y0 = Math.max(0, Math.floor(ry));
  const x1 = Math.min(srcW - 1, Math.floor(rx + rw) - 1);
  const y1 = Math.min(srcH - 1, Math.floor(ry + rh) - 1);
  const spanW = Math.max(1, x1 - x0 + 1);
  const spanH = Math.max(1, y1 - y0 + 1);

  const rowDarkRatio = (y: number): number => {
    let dark = 0;
    for (let x = x0; x <= x1; x++) {
      const idx = (y * srcW + x) * 4;
      if ((srcData[idx] + srcData[idx + 1] + srcData[idx + 2]) / 3 < 225) dark++;
    }
    return dark / spanW;
  };

  const colDarkRatio = (x: number, topY: number, botY: number): number => {
    let dark = 0;
    const h = Math.max(1, botY - topY + 1);
    for (let y = topY; y <= botY; y++) {
      const idx = (y * srcW + x) * 4;
      if ((srcData[idx] + srcData[idx + 1] + srcData[idx + 2]) / 3 < 225) dark++;
    }
    return dark / h;
  };

  const maxTrimY = Math.floor(spanH * 0.18);
  const maxTrimX = Math.floor(spanW * 0.12);

  let top = y0;
  let seenBorderTop = false;
  for (let off = 0; off < maxTrimY; off++) {
    const ratio = rowDarkRatio(y0 + off);
    if (ratio >= 0.34) {
      seenBorderTop = true;
      top = y0 + off + 3;
    } else if (!seenBorderTop && ratio <= 0.03) {
      top = y0 + off + 1;
    } else if (seenBorderTop && ratio <= 0.04) {
      top = y0 + off + 1;
    } else {
      break;
    }
  }

  let bottom = y1;
  let seenBorderBot = false;
  for (let off = 0; off < maxTrimY; off++) {
    const ratio = rowDarkRatio(y1 - off);
    if (ratio >= 0.34) {
      seenBorderBot = true;
      bottom = y1 - off - 3;
    } else if (!seenBorderBot && ratio <= 0.03) {
      bottom = y1 - off - 1;
    } else if (seenBorderBot && ratio <= 0.04) {
      bottom = y1 - off - 1;
    } else {
      break;
    }
  }

  if (bottom - top < spanH * 0.45) {
    top = y0;
    bottom = y1;
  }

  let left = x0;
  let seenBorderLeft = false;
  for (let off = 0; off < maxTrimX; off++) {
    const ratio = colDarkRatio(x0 + off, top, bottom);
    if (ratio >= 0.34) {
      seenBorderLeft = true;
      left = x0 + off + 3;
    } else if (!seenBorderLeft && ratio <= 0.03) {
      left = x0 + off + 1;
    } else if (seenBorderLeft && ratio <= 0.04) {
      left = x0 + off + 1;
    } else {
      break;
    }
  }

  let right = x1;
  let seenBorderRight = false;
  for (let off = 0; off < maxTrimX; off++) {
    const ratio = colDarkRatio(x1 - off, top, bottom);
    if (ratio >= 0.34) {
      seenBorderRight = true;
      right = x1 - off - 3;
    } else if (!seenBorderRight && ratio <= 0.03) {
      right = x1 - off - 1;
    } else if (seenBorderRight && ratio <= 0.04) {
      right = x1 - off - 1;
    } else {
      break;
    }
  }

  if (right - left < spanW * 0.5) {
    left = x0;
    right = x1;
  }

  return {
    sx: left,
    sy: top,
    sw: Math.max(1, right - left + 1),
    sh: Math.max(1, bottom - top + 1),
  };
}

export async function sliceGridSheetImage(
  imageSrc: string,
  options: SliceGridOptions = {}
): Promise<SlicedCellResult[]> {
  const cols = options.cols ?? 3;
  const rows = options.rows ?? 3;
  const trimRatio = options.trimRatio ?? (cols >= 4 ? 0.025 : 0.022);
  const outputWidth = options.outputWidth ?? 1920;
  const outputHeight = options.outputHeight ?? 1080;
  const reserveBottomMargin = options.reserveBottomMargin ?? true;
  const enforcePureWhite = options.enforcePureWhite ?? true;
  const sharpenAmount = options.sharpenAmount ?? 0.45;
  const contrastBoost = options.contrastBoost ?? 0.24;
  const removeBorderLines = options.removeBorderLines ?? true;

  const img = await loadImageElement(imageSrc);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;

  if (!natW || !natH) {
    throw new Error('元画像のサイズが取得できませんでした。');
  }

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = natW;
  srcCanvas.height = natH;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  let srcPixels: Uint8ClampedArray | null = null;
  if (srcCtx) {
    srcCtx.drawImage(img, 0, 0, natW, natH);
    srcPixels = srcCtx.getImageData(0, 0, natW, natH).data;
  }

  const rawCellW = natW / cols;
  const rawCellH = natH / rows;

  const canvas = document.createElement('canvas');
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas 2D コンテキストを初期化できませんでした。');
  }

  const results: SlicedCellResult[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const rx = c * rawCellW + rawCellW * trimRatio;
      const ry = r * rawCellH + rawCellH * trimRatio;
      const rw = Math.max(1, rawCellW * (1 - trimRatio * 2));
      const rh = Math.max(1, rawCellH * (1 - trimRatio * 2));

      const { sx, sy, sw, sh } =
        removeBorderLines && srcPixels
          ? findCleanCellInnerBounds(srcPixels, natW, natH, rx, ry, rw, rh)
          : { sx: rx, sy: ry, sw: rw, sh: rh };

      const { dataUrl, base64 } = processCellRegionToCanvas(img, canvas, ctx, sx, sy, sw, sh, {
        outputWidth,
        outputHeight,
        reserveBottomMargin,
        enforcePureWhite,
        sharpenAmount,
        contrastBoost,
        removeBorderLines,
      });

      const cellIndex = r * cols + c + 1;
      results.push({
        cellIndex,
        row: r + 1,
        col: c + 1,
        dataUrl,
        base64,
      });
    }
  }

  return results;
}

export async function processSingleReplacementImage(
  imageSrc: string,
  options: Omit<SliceGridOptions, 'cols' | 'rows'> = {}
): Promise<{ dataUrl: string; base64: string }> {
  const trimRatio = options.trimRatio ?? 0.015;
  const outputWidth = options.outputWidth ?? 1920;
  const outputHeight = options.outputHeight ?? 1080;
  const reserveBottomMargin = options.reserveBottomMargin ?? true;
  const enforcePureWhite = options.enforcePureWhite ?? true;
  const sharpenAmount = options.sharpenAmount ?? 0.45;
  const contrastBoost = options.contrastBoost ?? 0.24;
  const removeBorderLines = options.removeBorderLines ?? true;

  const img = await loadImageElement(imageSrc);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) {
    throw new Error('差し替え画像のサイズが取得できませんでした。');
  }

  const canvas = document.createElement('canvas');
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas 2D コンテキストを初期化できませんでした。');
  }

  const sx = natW * trimRatio;
  const sy = natH * trimRatio;
  const sw = Math.max(1, natW * (1 - trimRatio * 2));
  const sh = Math.max(1, natH * (1 - trimRatio * 2));

  return processCellRegionToCanvas(img, canvas, ctx, sx, sy, sw, sh, {
    outputWidth,
    outputHeight,
    reserveBottomMargin,
    enforcePureWhite,
    sharpenAmount,
    contrastBoost,
    removeBorderLines,
  });
}
