import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const WORKSPACE_FOLDERS_DIR = path.resolve(__dirname, 'workspace_data/folders');
export const GRID_MAPPINGS_DIR = path.resolve(__dirname, 'workspace_data/grid_mappings');
export const PUBLIC_PICTURE_DIR = path.resolve(__dirname, 'public/picture');
export const GENERATED_IMAGES_DIR = path.resolve(__dirname, 'src/assets/images');

export interface StoredParagraph {
  key: string;
  id: string;
  paragraphCode: string;
  volume: string;
  chapter: string;
  sourceFile: string;
  chapterTitle: string;
  text: string;
  symbolicConcept?: string;
  detectedCharacters?: string[];
  species?: Array<{
    japaneseName: string;
    scientificName: string;
    morphologyNotes: string;
  }>;
  antiGrotesqueNotes?: string;
  masterPrompt?: string;
}

export interface StoredFolderDoc {
  folderKey: string;
  volume: string;
  chapter: string;
  chapterTitle: string;
  updatedAt: string;
  items: StoredParagraph[];
}

export function ensureWorkspaceDirs() {
  fs.mkdirSync(WORKSPACE_FOLDERS_DIR, { recursive: true });
  fs.mkdirSync(GRID_MAPPINGS_DIR, { recursive: true });
  fs.mkdirSync(PUBLIC_PICTURE_DIR, { recursive: true });
  fs.mkdirSync(GENERATED_IMAGES_DIR, { recursive: true });
}

export function inferVolumeAndChapter(relativePath: string, contentHint = ''): {
  volume: string;
  chapter: string;
} {
  const normalizedPath = relativePath.replace(/\\/g, '/');
  let volume = 'vol01';
  let chapter = 'ch01';

  const volMatch =
    normalizedPath.match(/(?:^|[^a-z0-9])vol[_-]?(\d{1,2})(?:[^0-9]|$)/i) ||
    normalizedPath.match(/第\s*(\d{1,2})\s*巻/) ||
    normalizedPath.match(/(?:^|[/\\])(\d{1,2})_[^/\\]*[/\\](?:ch[_-]?\d{1,2}|第?\d{1,2}章|\d{1,2}_)/i) ||
    contentHint.match(/(?:^|[^a-z0-9])vol[_-]?(\d{1,2})(?:[^0-9]|$)/i) ||
    contentHint.match(/第\s*(\d{1,2})\s*巻/);
  if (volMatch) {
    volume = `vol${volMatch[1].padStart(2, '0')}`;
  }

  const baseName = path.posix.basename(normalizedPath);
  const parentDir = path.posix.basename(path.posix.dirname(normalizedPath));

  const chMatch =
    normalizedPath.match(/(?:^|[^a-z0-9])ch[_-]?(\d{1,2})(?:[^0-9]|$)/i) ||
    normalizedPath.match(/第\s*(\d{1,2})\s*章/) ||
    contentHint.match(/##+\s*ch(\d{1,2})[_-]?p\d+/i) ||
    contentHint.match(/(?:^|[^a-z0-9])ch(\d{1,2})[_-]?p\d+/i) ||
    contentHint.match(/第\s*(\d{1,2})\s*章/) ||
    baseName.match(/^(\d{1,2})_/) ||
    (parentDir && parentDir !== '.' ? parentDir.match(/^(\d{1,2})_/) : null);
  if (chMatch) {
    chapter = `ch${chMatch[1].padStart(2, '0')}`;
  }

  return { volume, chapter };
}

export function parseMarkdownOnServer(relativePath: string, content: string): StoredParagraph[] {
  const normalized = content.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const { volume: defaultVol, chapter: defaultCh } = inferVolumeAndChapter(relativePath, normalized);
  const fileName = path.basename(relativePath);

  let chapterTitle = '';
  const items: StoredParagraph[] = [];
  let currentId: string | null = null;
  let currentChapter = defaultCh;
  let currentParaCode = '';
  let buffer: string[] = [];

  const flushCurrent = () => {
    if (!currentId) return;
    const text = buffer.join('\n').trim();
    if (text.length > 0) {
      items.push({
        key: `${defaultVol}/${currentChapter}/${currentParaCode}`,
        id: currentId,
        paragraphCode: currentParaCode,
        volume: defaultVol,
        chapter: currentChapter,
        sourceFile: fileName,
        chapterTitle: chapterTitle || `${defaultVol} ${currentChapter}`,
        text,
      });
    }
    buffer = [];
  };

  for (const line of lines) {
    const h1Match = line.match(/^#\s+(.+)$/);
    if (h1Match && !chapterTitle) {
      chapterTitle = h1Match[1].trim();
      continue;
    }

    const headingMatch = line.match(
      /^#{2,4}\s+(?:[【\[])?((?:ch\d{1,2}[_-])?p\d{1,4})(?:[】\]])?(?:\b|[:：\s]|$)/i
    );
    if (headingMatch) {
      flushCurrent();
      const rawId = headingMatch[1].toLowerCase().replace('_', '-');
      const parts = rawId.match(/^(?:(ch\d{1,2})-)?p(\d{1,4})$/i);
      if (parts) {
        currentChapter = parts[1] ? `ch${parts[1].replace(/ch/i, '').padStart(2, '0')}` : defaultCh;
        currentParaCode = `p${parts[2].padStart(3, '0')}`;
        currentId = `${currentChapter}-${currentParaCode}`;
      } else {
        currentId = rawId;
        currentParaCode = rawId;
      }
      continue;
    }

    if (currentId) {
      buffer.push(line);
    }
  }

  flushCurrent();
  return items;
}

function normalizeJsonEntry(
  raw: Record<string, unknown>,
  fallbackVol: string,
  fallbackCh: string,
  fileName: string,
  fallbackChapterTitle?: string
): StoredParagraph | null {
  const rawId = String(raw.id || raw.paragraphId || raw.paraId || raw.key || '').trim();
  const outputPath = String(raw.outputPath || raw.path || '');
  const text = String(raw.sourceText || raw.text || raw.content || raw.body || '').trim();

  let volume = String(raw.volume || fallbackVol).toLowerCase();
  let chapter = String(raw.chapter || fallbackCh).toLowerCase();
  if (/^\d{1,2}$/.test(volume)) volume = `vol${volume.padStart(2, '0')}`;
  if (/^\d{1,2}$/.test(chapter)) chapter = `ch${chapter.padStart(2, '0')}`;
  let paragraphCode = String(raw.paragraphCode || '');

  const pathMatch = (outputPath || String(raw.key || '')).match(
    /(vol\d{1,2})[/\\](ch\d{1,2})[/\\](p\d{1,4})/i
  );
  if (pathMatch) {
    volume = `vol${pathMatch[1].replace(/vol/i, '').padStart(2, '0')}`;
    chapter = `ch${pathMatch[2].replace(/ch/i, '').padStart(2, '0')}`;
    paragraphCode = `p${pathMatch[3].replace(/p/i, '').padStart(3, '0')}`;
  } else {
    const idMatch = rawId.match(/^(?:(ch\d{1,2})[_-])?p(\d{1,4})$/i);
    if (idMatch) {
      if (idMatch[1]) {
        chapter = `ch${idMatch[1].replace(/ch/i, '').padStart(2, '0')}`;
      }
      paragraphCode = `p${idMatch[2].padStart(3, '0')}`;
    }
  }

  if (!paragraphCode) {
    const pOnly = rawId.match(/p(\d{1,4})/i);
    if (pOnly) paragraphCode = `p${pOnly[1].padStart(3, '0')}`;
  } else {
    const pNorm = paragraphCode.match(/^p?(\d{1,4})$/i);
    if (pNorm) paragraphCode = `p${pNorm[1].padStart(3, '0')}`;
  }

  if (!paragraphCode) return null;

  const id = `${chapter}-${paragraphCode}`;
  const key = `${volume}/${chapter}/${paragraphCode}`;

  return {
    key,
    id,
    paragraphCode,
    volume,
    chapter,
    sourceFile: String(raw.sourceFile || fileName),
    chapterTitle: String(raw.chapterTitle || fallbackChapterTitle || `${volume} ${chapter}`),
    text: text || String(raw.symbolicConcept || ''),
    symbolicConcept: typeof raw.symbolicConcept === 'string' ? raw.symbolicConcept : undefined,
    detectedCharacters: Array.isArray(raw.detectedCharacters)
      ? raw.detectedCharacters.map(String)
      : undefined,
    species: Array.isArray(raw.species)
      ? (raw.species as StoredParagraph['species'])
      : undefined,
    antiGrotesqueNotes:
      typeof raw.antiGrotesqueNotes === 'string' ? raw.antiGrotesqueNotes : undefined,
    masterPrompt: typeof raw.masterPrompt === 'string' ? raw.masterPrompt : undefined,
  };
}

export function parseJsonOnServer(relativePath: string, content: string): StoredParagraph[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return [];
  }

  const fileName = path.basename(relativePath);
  const { volume: defaultVol, chapter: defaultCh } = inferVolumeAndChapter(relativePath, content);
  const collected: StoredParagraph[] = [];

  if (
    parsed &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    Array.isArray((parsed as { batches?: unknown[] }).batches)
  ) {
    const obj = parsed as { folder?: string; chapterTitle?: string; batches: Array<{ items?: unknown[] }> };
    const folderHint = obj.folder ? inferVolumeAndChapter(obj.folder) : { volume: defaultVol, chapter: defaultCh };
    for (const batch of obj.batches) {
      if (!Array.isArray(batch?.items)) continue;
      for (const entry of batch.items) {
        if (entry && typeof entry === 'object') {
          const norm = normalizeJsonEntry(
            entry as Record<string, unknown>,
            folderHint.volume,
            folderHint.chapter,
            fileName,
            typeof obj.chapterTitle === 'string' ? obj.chapterTitle : undefined
          );
          if (norm) collected.push(norm);
        }
      }
    }
    return collected;
  }

  if (Array.isArray(parsed)) {
    for (const entry of parsed) {
      if (entry && typeof entry === 'object') {
        const norm = normalizeJsonEntry(
          entry as Record<string, unknown>,
          defaultVol,
          defaultCh,
          fileName
        );
        if (norm) collected.push(norm);
      }
    }
    return collected;
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const objVol =
      typeof obj.volume === 'string' && obj.volume.trim()
        ? obj.volume.trim().toLowerCase()
        : defaultVol;
    const objCh =
      typeof obj.chapter === 'string' && obj.chapter.trim()
        ? obj.chapter.trim().toLowerCase()
        : defaultCh;
    const objTitle = typeof obj.chapterTitle === 'string' ? obj.chapterTitle : undefined;

    if (Array.isArray(obj.chapters)) {
      for (const chObj of obj.chapters) {
        if (chObj && typeof chObj === 'object') {
          const chRec = chObj as Record<string, unknown>;
          const cVol = typeof chRec.volume === 'string' ? chRec.volume : objVol;
          const cCh = typeof chRec.chapter === 'string' ? chRec.chapter : objCh;
          const cTitle = typeof chRec.chapterTitle === 'string' ? chRec.chapterTitle : objTitle;
          const chItems = chRec.items || chRec.paragraphs || chRec.entries;
          if (Array.isArray(chItems)) {
            for (const entry of chItems) {
              if (entry && typeof entry === 'object') {
                const norm = normalizeJsonEntry(
                  entry as Record<string, unknown>,
                  cVol,
                  cCh,
                  fileName,
                  cTitle
                );
                if (norm) collected.push(norm);
              }
            }
          }
        }
      }
      if (collected.length > 0) return collected;
    }

    const listCandidate =
      obj.items || obj.paragraphs || obj.entries || obj.scenes || obj.sections || obj.blocks || obj.data;
    if (Array.isArray(listCandidate)) {
      for (const entry of listCandidate) {
        if (entry && typeof entry === 'object') {
          const norm = normalizeJsonEntry(
            entry as Record<string, unknown>,
            objVol,
            objCh,
            fileName,
            objTitle
          );
          if (norm) collected.push(norm);
        }
      }
      return collected;
    }

    for (const [k, v] of Object.entries(obj)) {
      if (/^(?:ch\d{1,2}[_-])?p\d{1,4}$/i.test(k) && v && typeof v === 'object') {
        const norm = normalizeJsonEntry(
          { id: k, ...(v as Record<string, unknown>) },
          objVol,
          objCh,
          fileName,
          objTitle
        );
        if (norm) collected.push(norm);
      } else if (/^(?:ch\d{1,2}[_-])?p\d{1,4}$/i.test(k) && typeof v === 'string') {
        const norm = normalizeJsonEntry(
          { id: k, text: v },
          objVol,
          objCh,
          fileName,
          objTitle
        );
        if (norm) collected.push(norm);
      }
    }
  }

  return collected;
}

export function findExistingImageUrl(
  volume: string,
  chapter: string,
  paragraphCode: string
): string | undefined {
  const picDir = path.join(PUBLIC_PICTURE_DIR, volume, chapter);
  if (fs.existsSync(picDir)) {
    for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
      const candidate = path.join(picDir, `${paragraphCode}${ext}`);
      if (fs.existsSync(candidate)) {
        const stat = fs.statSync(candidate);
        return `/picture/${volume}/${chapter}/${paragraphCode}${ext}?v=${Math.floor(stat.mtimeMs)}`;
      }
    }
  }

  if (fs.existsSync(GENERATED_IMAGES_DIR)) {
    const files = fs.readdirSync(GENERATED_IMAGES_DIR);
    const exactPrefix = `${volume}_${chapter}_${paragraphCode}_`.toLowerCase();
    const samplePrefix = `sample_${chapter}_${paragraphCode}_`.toLowerCase();

    const matched = files
      .filter((f) => {
        const low = f.toLowerCase();
        return (
          (low.startsWith(exactPrefix) || low.startsWith(samplePrefix)) &&
          /\.(png|jpe?g|webp)$/i.test(low)
        );
      })
      .sort()
      .pop();

    if (matched) {
      const stat = fs.statSync(path.join(GENERATED_IMAGES_DIR, matched));
      return `/src/assets/images/${matched}?v=${Math.floor(stat.mtimeMs)}`;
    }
  }

  return undefined;
}

const activeSyncTouchedFolders = new Map<string, Set<string>>();

export function upsertStoredFolders(
  paragraphs: StoredParagraph[],
  overwrite = false,
  syncRunId?: string
): { updatedFolders: number; updatedFolderKeys: string[] } {
  ensureWorkspaceDirs();
  const byFolder = new Map<string, StoredParagraph[]>();

  for (const p of paragraphs) {
    const folderKey = `${p.volume}_${p.chapter}`;
    const list = byFolder.get(folderKey) || [];
    list.push(p);
    byFolder.set(folderKey, list);
  }

  let touchedInRun: Set<string> | undefined;
  if (syncRunId) {
    if (activeSyncTouchedFolders.size > 8) {
      activeSyncTouchedFolders.clear();
    }
    touchedInRun = activeSyncTouchedFolders.get(syncRunId);
    if (!touchedInRun) {
      touchedInRun = new Set<string>();
      activeSyncTouchedFolders.set(syncRunId, touchedInRun);
    }
  }

  let updatedFolders = 0;
  const updatedFolderKeys: string[] = [];

  for (const [folderFileKey, incoming] of byFolder.entries()) {
    const filePath = path.join(WORKSPACE_FOLDERS_DIR, `${folderFileKey}.json`);
    let existingItems: StoredParagraph[] = [];
    if (fs.existsSync(filePath)) {
      try {
        const doc = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as StoredFolderDoc;
        existingItems = doc.items || [];
      } catch {
        existingItems = [];
      }
    }

    const prevByKey = new Map<string, StoredParagraph>();
    for (const ex of existingItems) {
      prevByKey.set(ex.key, ex);
    }

    const shouldReplaceChapterItems = Boolean(
      overwrite && (!touchedInRun || !touchedInRun.has(folderFileKey))
    );
    if (touchedInRun) {
      touchedInRun.add(folderFileKey);
    }

    const mergedMap = new Map<string, StoredParagraph>();
    if (!shouldReplaceChapterItems) {
      for (const ex of existingItems) {
        mergedMap.set(ex.key, ex);
      }
    }

    for (const inc of incoming) {
      const prev = prevByKey.get(inc.key);
      mergedMap.set(inc.key, {
        ...prev,
        ...inc,
        text: inc.text || prev?.text || '',
        chapterTitle: overwrite
          ? inc.chapterTitle || prev?.chapterTitle || `${inc.volume} ${inc.chapter}`
          : prev?.chapterTitle || inc.chapterTitle || `${inc.volume} ${inc.chapter}`,
        symbolicConcept: overwrite
          ? inc.symbolicConcept ?? prev?.symbolicConcept
          : inc.symbolicConcept || prev?.symbolicConcept,
        detectedCharacters: overwrite
          ? inc.detectedCharacters ?? prev?.detectedCharacters
          : inc.detectedCharacters?.length
          ? inc.detectedCharacters
          : prev?.detectedCharacters,
        species: overwrite
          ? inc.species ?? prev?.species
          : inc.species?.length
          ? inc.species
          : prev?.species,
        antiGrotesqueNotes: overwrite
          ? inc.antiGrotesqueNotes ?? prev?.antiGrotesqueNotes
          : inc.antiGrotesqueNotes || prev?.antiGrotesqueNotes,
        masterPrompt: overwrite
          ? inc.masterPrompt ?? prev?.masterPrompt
          : inc.masterPrompt || prev?.masterPrompt,
      });
    }

    const sortedItems = Array.from(mergedMap.values()).sort((a, b) =>
      a.paragraphCode.localeCompare(b.paragraphCode, undefined, { numeric: true })
    );

    const first = sortedItems[0];
    const folderKey = `${first.volume}/${first.chapter}`;
    const doc: StoredFolderDoc = {
      folderKey,
      volume: first.volume,
      chapter: first.chapter,
      chapterTitle: first.chapterTitle || `${first.volume} ${first.chapter}`,
      updatedAt: new Date().toISOString(),
      items: sortedItems,
    };

    fs.writeFileSync(filePath, JSON.stringify(doc, null, 2), 'utf-8');
    updatedFolders += 1;
    updatedFolderKeys.push(folderKey);
  }

  return { updatedFolders, updatedFolderKeys };
}

export function seedDefaultFolderIfEmpty() {
  ensureWorkspaceDirs();
  const existingFiles = fs.readdirSync(WORKSPACE_FOLDERS_DIR).filter((f) => f.endsWith('.json'));
  if (existingFiles.length > 0) return;

  const samplePath = path.resolve(
    __dirname,
    'public/assets/aistudio/01_ch01_youtube_4b3917d7.md'
  );
  if (!fs.existsSync(samplePath)) return;

  const content = fs.readFileSync(samplePath, 'utf-8');
  const parsed = parseMarkdownOnServer('vol01/ch01/01_ch01_youtube.md', content);
  if (parsed.length > 0) {
    upsertStoredFolders(parsed);
  }
}

export function syncGeneratedImagesToPictureFolder() {
  ensureWorkspaceDirs();
  if (!fs.existsSync(GENERATED_IMAGES_DIR)) return;

  const files = fs.readdirSync(GENERATED_IMAGES_DIR).sort();
  const latestByTarget = new Map<
    string,
    { src: string; ext: string; volume: string; chapter: string; paragraphCode: string }
  >();

  for (const file of files) {
    const m = file.match(/^(vol\d{2})_(ch\d{2})_(p\d{3,4})_.*\.(png|jpe?g|webp)$/i);
    if (!m) continue;
    const volume = m[1].toLowerCase();
    const chapter = m[2].toLowerCase();
    const paragraphCode = m[3].toLowerCase();
    const ext = m[4].toLowerCase() === 'jpeg' ? 'jpg' : m[4].toLowerCase();
    latestByTarget.set(`${volume}/${chapter}/${paragraphCode}`, {
      src: path.join(GENERATED_IMAGES_DIR, file),
      ext,
      volume,
      chapter,
      paragraphCode,
    });
  }

  for (const entry of latestByTarget.values()) {
    const targetDir = path.join(PUBLIC_PICTURE_DIR, entry.volume, entry.chapter);
    fs.mkdirSync(targetDir, { recursive: true });
    const dest = path.join(targetDir, `${entry.paragraphCode}.${entry.ext}`);
    const srcStat = fs.statSync(entry.src);

    let hasNewerPublicFile = false;
    for (const candidateExt of ['png', 'jpg', 'jpeg', 'webp']) {
      const candidatePath = path.join(targetDir, `${entry.paragraphCode}.${candidateExt}`);
      if (fs.existsSync(candidatePath)) {
        const cStat = fs.statSync(candidatePath);
        if (cStat.mtimeMs > srcStat.mtimeMs) {
          hasNewerPublicFile = true;
          break;
        }
      }
    }
    if (hasNewerPublicFile) continue;

    const destStat = fs.existsSync(dest) ? fs.statSync(dest) : null;
    if (!destStat || destStat.size !== srcStat.size || destStat.mtimeMs < srcStat.mtimeMs) {
      fs.copyFileSync(entry.src, dest);
    }
  }
}

export function listStoredFolders() {
  ensureWorkspaceDirs();
  seedDefaultFolderIfEmpty();
  syncGeneratedImagesToPictureFolder();

  const files = fs
    .readdirSync(WORKSPACE_FOLDERS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  return files.map((file) => {
    const doc = JSON.parse(
      fs.readFileSync(path.join(WORKSPACE_FOLDERS_DIR, file), 'utf-8')
    ) as StoredFolderDoc;
    let done = 0;
    for (const item of doc.items) {
      if (findExistingImageUrl(item.volume, item.chapter, item.paragraphCode)) {
        done += 1;
      }
    }
    return {
      folderKey: doc.folderKey,
      volume: doc.volume,
      chapter: doc.chapter,
      chapterTitle: doc.chapterTitle,
      total: doc.items.length,
      done,
      missing: doc.items.length - done,
    };
  });
}

export function loadStoredFolder(volume: string, chapter: string) {
  ensureWorkspaceDirs();
  seedDefaultFolderIfEmpty();
  syncGeneratedImagesToPictureFolder();

  const filePath = path.join(WORKSPACE_FOLDERS_DIR, `${volume}_${chapter}.json`);
  if (!fs.existsSync(filePath)) return null;

  const doc = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as StoredFolderDoc;
  const enriched = doc.items.map((item) => {
    const imageUrl = findExistingImageUrl(item.volume, item.chapter, item.paragraphCode);
    return {
      ...item,
      status: imageUrl ? ('done' as const) : ('idle' as const),
      imageUrl,
    };
  });

  return {
    ...doc,
    items: enriched,
  };
}

export function saveItemToDisk(payload: {
  volume: string;
  chapter: string;
  paragraphCode: string;
  symbolicConcept?: string;
  detectedCharacters?: string[];
  species?: StoredParagraph['species'];
  antiGrotesqueNotes?: string;
  masterPrompt?: string;
  pngDataUrl?: string;
}) {
  ensureWorkspaceDirs();
  const { volume, chapter, paragraphCode } = payload;

  if (payload.pngDataUrl && payload.pngDataUrl.startsWith('data:image/')) {
    const match = payload.pngDataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
    if (match) {
      const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
      const targetDir = path.join(PUBLIC_PICTURE_DIR, volume, chapter);
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(
        path.join(targetDir, `${paragraphCode}.${ext}`),
        Buffer.from(match[2], 'base64')
      );
    }
  }

  const filePath = path.join(WORKSPACE_FOLDERS_DIR, `${volume}_${chapter}.json`);
  if (!fs.existsSync(filePath)) return;

  const doc = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as StoredFolderDoc;
  doc.items = doc.items.map((it) => {
    if (it.paragraphCode !== paragraphCode) return it;
    return {
      ...it,
      symbolicConcept: payload.symbolicConcept ?? it.symbolicConcept,
      detectedCharacters: payload.detectedCharacters ?? it.detectedCharacters,
      species: payload.species ?? it.species,
      antiGrotesqueNotes: payload.antiGrotesqueNotes ?? it.antiGrotesqueNotes,
      masterPrompt: payload.masterPrompt ?? it.masterPrompt,
    };
  });
  doc.updatedAt = new Date().toISOString();
  fs.writeFileSync(filePath, JSON.stringify(doc, null, 2), 'utf-8');
}

export interface ImportedImagePayload {
  volume: string;
  chapter: string;
  paragraphCode: string;
  ext?: string;
  base64: string;
  symbolicConcept?: string;
  detectedCharacters?: string[];
  species?: StoredParagraph['species'];
  antiGrotesqueNotes?: string;
  masterPrompt?: string;
}

export function importImagesToDisk(items: ImportedImagePayload[]): {
  savedCount: number;
  matchedCount: number;
  touchedFolders: string[];
} {
  ensureWorkspaceDirs();

  const touchedFolderDocs = new Map<string, StoredFolderDoc>();
  const touchedFolders = new Set<string>();
  let savedCount = 0;
  let matchedCount = 0;

  for (const item of items) {
    const volume = String(item.volume || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const chapter = String(item.chapter || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const paragraphCode = String(item.paragraphCode || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!volume || !chapter || !paragraphCode || !item.base64) continue;

    const rawExt = String(item.ext || 'png').toLowerCase();
    const ext = rawExt === 'jpeg' ? 'jpg' : ['png', 'jpg', 'webp'].includes(rawExt) ? rawExt : 'png';

    const rawBase64 = item.base64.includes(',') ? item.base64.split(',')[1] : item.base64;
    if (!rawBase64) continue;

    const targetDir = path.join(PUBLIC_PICTURE_DIR, volume, chapter);
    fs.mkdirSync(targetDir, { recursive: true });

    for (const oldExt of ['png', 'jpg', 'jpeg', 'webp']) {
      const oldPath = path.join(targetDir, `${paragraphCode}.${oldExt}`);
      if (fs.existsSync(oldPath)) {
        fs.unlinkSync(oldPath);
      }
    }

    fs.writeFileSync(path.join(targetDir, `${paragraphCode}.${ext}`), Buffer.from(rawBase64, 'base64'));
    savedCount += 1;

    const folderKey = `${volume}_${chapter}`;
    touchedFolders.add(`${volume}/${chapter}`);

    let doc = touchedFolderDocs.get(folderKey);
    if (!doc) {
      const folderPath = path.join(WORKSPACE_FOLDERS_DIR, `${folderKey}.json`);
      if (fs.existsSync(folderPath)) {
        try {
          doc = JSON.parse(fs.readFileSync(folderPath, 'utf-8')) as StoredFolderDoc;
          touchedFolderDocs.set(folderKey, doc);
        } catch {
          doc = undefined;
        }
      }
    }

    if (doc) {
      let found = false;
      doc.items = doc.items.map((it) => {
        if (it.paragraphCode.toLowerCase() !== paragraphCode) return it;
        found = true;
        return {
          ...it,
          symbolicConcept: item.symbolicConcept || it.symbolicConcept,
          detectedCharacters: item.detectedCharacters?.length
            ? item.detectedCharacters
            : it.detectedCharacters,
          species: item.species?.length ? item.species : it.species,
          antiGrotesqueNotes: item.antiGrotesqueNotes || it.antiGrotesqueNotes,
          masterPrompt: item.masterPrompt || it.masterPrompt,
        };
      });
      if (found) matchedCount += 1;
    }
  }

  const now = new Date().toISOString();
  for (const [folderKey, doc] of touchedFolderDocs.entries()) {
    doc.updatedAt = now;
    fs.writeFileSync(
      path.join(WORKSPACE_FOLDERS_DIR, `${folderKey}.json`),
      JSON.stringify(doc, null, 2),
      'utf-8'
    );
  }

  return {
    savedCount,
    matchedCount,
    touchedFolders: Array.from(touchedFolders),
  };
}

export interface GridCellAssignment {
  sheetIndex: number;
  cellIndex: number;
  row: number;
  col: number;
  key: string;
  id: string;
  volume: string;
  chapter: string;
  paragraphCode: string;
  chapterTitle: string;
  text: string;
}

export type SheetGridMode = '3x3' | '4x3' | '4x4';

export interface GridBatchMapping {
  version: number;
  gridSize: '3x3' | '4x3' | '4x4' | 'mixed';
  sheetGrids?: SheetGridMode[];
  maxSheets: number;
  createdAt: string;
  sourceRule: string;
  totalAssigned: number;
  cells: GridCellAssignment[];
}

export function normalizeSheetGrids(
  sheetGrids?: Array<string>,
  fallbackMode: SheetGridMode = '3x3'
): SheetGridMode[] {
  return Array.from({ length: 5 }, (_, i) => {
    const val = sheetGrids?.[i];
    return val === '4x4'
      ? '4x4'
      : val === '4x3'
      ? '4x3'
      : val === '3x3'
      ? '3x3'
      : fallbackMode;
  });
}

export function getMissingQueueInOrder(
  limitOrGrids: number | SheetGridMode[] = 45
): GridBatchMapping {
  ensureWorkspaceDirs();
  const folders = listStoredFolders();
  const cells: GridCellAssignment[] = [];

  const sheetGrids: SheetGridMode[] = Array.isArray(limitOrGrids)
    ? normalizeSheetGrids(limitOrGrids)
    : Array.from({ length: 5 }, () => '3x3');
  const perSheetCaps = sheetGrids.map((g) => (g === '4x4' ? 16 : g === '4x3' ? 12 : 9));
  const totalLimit = Array.isArray(limitOrGrids)
    ? perSheetCaps.reduce((sum, n) => sum + n, 0)
    : limitOrGrids;

  let currentSheetIdx = 0;
  let countInCurrentSheet = 0;

  for (const folder of folders) {
    if (folder.missing <= 0) continue;
    const loaded = loadStoredFolder(folder.volume, folder.chapter);
    if (!loaded) continue;

    for (const item of loaded.items) {
      if (item.status === 'done') continue;
      if (cells.length >= totalLimit || currentSheetIdx >= 5) break;

      const cap = perSheetCaps[currentSheetIdx];
      const cols = cap >= 12 ? 4 : 3;
      const sheetIndex = currentSheetIdx + 1;
      const cellIndex = countInCurrentSheet + 1;
      const row = Math.floor(countInCurrentSheet / cols) + 1;
      const col = (countInCurrentSheet % cols) + 1;

      cells.push({
        sheetIndex,
        cellIndex,
        row,
        col,
        key: item.key,
        id: item.id,
        volume: item.volume,
        chapter: item.chapter,
        paragraphCode: item.paragraphCode,
        chapterTitle: item.chapterTitle,
        text: item.text,
      });

      countInCurrentSheet += 1;
      if (countInCurrentSheet >= cap) {
        currentSheetIdx += 1;
        countInCurrentSheet = 0;
      }
    }

    if (cells.length >= totalLimit || currentSheetIdx >= 5) break;
  }

  const allSame3 = sheetGrids.every((g) => g === '3x3');
  const allSame4x3 = sheetGrids.every((g) => g === '4x3');
  const allSame4 = sheetGrids.every((g) => g === '4x4');
  const gridSize: '3x3' | '4x3' | '4x4' | 'mixed' = allSame3
    ? '3x3'
    : allSame4x3
    ? '4x3'
    : allSame4
    ? '4x4'
    : 'mixed';

  return {
    version: 1,
    gridSize,
    sheetGrids,
    maxSheets: 5,
    createdAt: new Date().toISOString(),
    sourceRule: 'ch01-p001_ascending_missing_only',
    totalAssigned: cells.length,
    cells,
  };
}

const LATEST_MAPPING_FILE = 'latest_3x3_mapping.json';

export function clearStaleGridState() {
  ensureWorkspaceDirs();
  const mappingPath = path.join(GRID_MAPPINGS_DIR, LATEST_MAPPING_FILE);
  if (fs.existsSync(mappingPath)) {
    fs.unlinkSync(mappingPath);
  }
  if (fs.existsSync(GENERATED_IMAGES_DIR)) {
    for (const file of fs.readdirSync(GENERATED_IMAGES_DIR)) {
      if (/^grid(?:3x3|4x3|4x4)_sheet0?\d_.*\.(png|jpe?g|webp)$/i.test(file)) {
        fs.unlinkSync(path.join(GENERATED_IMAGES_DIR, file));
      }
    }
  }
}

export function loadGridMapping(): GridBatchMapping | null {
  ensureWorkspaceDirs();
  const filePath = path.join(GRID_MAPPINGS_DIR, LATEST_MAPPING_FILE);
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as GridBatchMapping;
    if (!parsed || !Array.isArray(parsed.cells) || parsed.cells.length === 0) {
      return null;
    }

    const hasStoredFolders = fs
      .readdirSync(WORKSPACE_FOLDERS_DIR)
      .some((f) => f.endsWith('.json'));
    if (!hasStoredFolders) {
      return parsed;
    }

    const folderCache = new Map<string, Set<string>>();
    for (const cell of parsed.cells) {
      const fKey = `${cell.volume}_${cell.chapter}`;
      let validKeys = folderCache.get(fKey);
      if (!validKeys) {
        const loaded = loadStoredFolder(cell.volume, cell.chapter);
        validKeys = new Set(
          (loaded?.items || []).filter((it) => it.status !== 'done').map((it) => it.key)
        );
        folderCache.set(fKey, validKeys);
      }
      if (!validKeys.has(cell.key)) {
        return null;
      }
    }

    return parsed;
  } catch {
    return null;
  }
}

export function saveGridMapping(mapping: GridBatchMapping): GridBatchMapping {
  ensureWorkspaceDirs();
  const normalizedGrids = mapping.sheetGrids
    ? normalizeSheetGrids(mapping.sheetGrids)
    : undefined;
  const gridSize: '3x3' | '4x3' | '4x4' | 'mixed' =
    mapping.gridSize === '4x4' ||
    mapping.gridSize === '4x3' ||
    mapping.gridSize === 'mixed'
      ? mapping.gridSize
      : '3x3';

  const normalized: GridBatchMapping = {
    version: 1,
    gridSize,
    ...(normalizedGrids ? { sheetGrids: normalizedGrids } : {}),
    maxSheets: 5,
    createdAt: mapping.createdAt || new Date().toISOString(),
    sourceRule: mapping.sourceRule || 'ch01-p001_ascending_missing_only',
    totalAssigned: Array.isArray(mapping.cells) ? mapping.cells.length : 0,
    cells: Array.isArray(mapping.cells) ? mapping.cells : [],
  };
  fs.writeFileSync(
    path.join(GRID_MAPPINGS_DIR, LATEST_MAPPING_FILE),
    JSON.stringify(normalized, null, 2),
    'utf-8'
  );
  return normalized;
}

export function pruneWorkspaceFolders(keepFolderKeys: string[]): {
  removedFolders: number;
  removedPictureDirs: number;
  clearedGridState: boolean;
} {
  ensureWorkspaceDirs();
  const keepSet = new Set(keepFolderKeys.map((k) => k.toLowerCase()));
  if (keepSet.size === 0) {
    return { removedFolders: 0, removedPictureDirs: 0, clearedGridState: false };
  }

  let removedFolders = 0;
  for (const file of fs.readdirSync(WORKSPACE_FOLDERS_DIR)) {
    if (!file.endsWith('.json')) continue;
    const fullPath = path.join(WORKSPACE_FOLDERS_DIR, file);
    try {
      const doc = JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as StoredFolderDoc;
      if (!keepSet.has(String(doc.folderKey || '').toLowerCase())) {
        fs.unlinkSync(fullPath);
        removedFolders += 1;
      }
    } catch {
      fs.unlinkSync(fullPath);
      removedFolders += 1;
    }
  }

  let removedPictureDirs = 0;
  if (fs.existsSync(PUBLIC_PICTURE_DIR)) {
    for (const vol of fs.readdirSync(PUBLIC_PICTURE_DIR)) {
      const volDir = path.join(PUBLIC_PICTURE_DIR, vol);
      if (!fs.statSync(volDir).isDirectory()) continue;
      for (const ch of fs.readdirSync(volDir)) {
        const chDir = path.join(volDir, ch);
        if (!fs.statSync(chDir).isDirectory()) continue;
        const fKey = `${vol.toLowerCase()}/${ch.toLowerCase()}`;
        if (!keepSet.has(fKey)) {
          fs.rmSync(chDir, { recursive: true, force: true });
          removedPictureDirs += 1;
        }
      }
      if (fs.readdirSync(volDir).length === 0) {
        fs.rmdirSync(volDir);
      }
    }
  }

  let clearedGridState = false;
  if (removedFolders > 0 || loadGridMapping() === null) {
    clearStaleGridState();
    clearedGridState = true;
  }

  return { removedFolders, removedPictureDirs, clearedGridState };
}

export function pruneWorkspaceImages(
  syncedByChapter: Record<string, string[]>,
  replaceAllPictures = false
): { removedFiles: number; removedDirs: number } {
  ensureWorkspaceDirs();
  let removedFiles = 0;
  let removedDirs = 0;
  if (!fs.existsSync(PUBLIC_PICTURE_DIR)) {
    return { removedFiles, removedDirs };
  }

  const normalizedMap = new Map<string, Set<string>>();
  for (const [folderKey, codes] of Object.entries(syncedByChapter || {})) {
    normalizedMap.set(
      folderKey.toLowerCase(),
      new Set((codes || []).map((c) => c.toLowerCase()))
    );
  }

  for (const vol of fs.readdirSync(PUBLIC_PICTURE_DIR)) {
    const volDir = path.join(PUBLIC_PICTURE_DIR, vol);
    if (!fs.statSync(volDir).isDirectory()) continue;
    for (const ch of fs.readdirSync(volDir)) {
      const chDir = path.join(volDir, ch);
      if (!fs.statSync(chDir).isDirectory()) continue;
      const folderKey = `${vol.toLowerCase()}/${ch.toLowerCase()}`;
      const keepCodes = normalizedMap.get(folderKey);

      if (keepCodes) {
        for (const file of fs.readdirSync(chDir)) {
          const base = file.replace(/\.(png|jpe?g|webp)$/i, '').toLowerCase();
          if (!keepCodes.has(base)) {
            fs.unlinkSync(path.join(chDir, file));
            removedFiles += 1;
          }
        }
      } else if (replaceAllPictures && normalizedMap.size > 0) {
        fs.rmSync(chDir, { recursive: true, force: true });
        removedDirs += 1;
      }
    }
    if (fs.existsSync(volDir) && fs.readdirSync(volDir).length === 0) {
      fs.rmdirSync(volDir);
    }
  }

  if (loadGridMapping() === null) {
    clearStaleGridState();
  }

  return { removedFiles, removedDirs };
}

export function listPreloadedGridSheets(): Array<{
  sheetIndex: number;
  fileName: string;
  url: string;
  gridSize: SheetGridMode;
}> {
  ensureWorkspaceDirs();
  if (!fs.existsSync(GENERATED_IMAGES_DIR)) return [];
  if (loadGridMapping() === null) {
    // Only show preloaded sheets if they match a valid saved mapping or were freshly created for the current queue
    const hasMappingFile = fs.existsSync(path.join(GRID_MAPPINGS_DIR, LATEST_MAPPING_FILE));
    if (hasMappingFile) {
      clearStaleGridState();
      return [];
    }
  }
  const files = fs.readdirSync(GENERATED_IMAGES_DIR).sort();
  const bySheet = new Map<
    number,
    { sheetIndex: number; fileName: string; url: string; gridSize: SheetGridMode }
  >();

  for (const file of files) {
    const m = file.match(/^grid(3x3|4x3|4x4)_sheet0?(\d)_.*\.(png|jpe?g|webp)$/i);
    if (!m) continue;
    const rawGrid = m[1].toLowerCase();
    const gridSize: SheetGridMode =
      rawGrid === '4x4' ? '4x4' : rawGrid === '4x3' ? '4x3' : '3x3';
    const sheetIndex = Number(m[2]);
    if (sheetIndex < 1 || sheetIndex > 5) continue;
    const stat = fs.statSync(path.join(GENERATED_IMAGES_DIR, file));
    bySheet.set(sheetIndex, {
      sheetIndex,
      fileName: file,
      url: `/src/assets/images/${file}?v=${Math.floor(stat.mtimeMs)}`,
      gridSize,
    });
  }

  return Array.from(bySheet.values()).sort((a, b) => a.sheetIndex - b.sheetIndex);
}
