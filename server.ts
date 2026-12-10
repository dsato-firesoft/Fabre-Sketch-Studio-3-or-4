import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { FABRE_SKILL_MARKDOWN } from './src/data/fabreSkillMd';
import {
  getMissingQueueInOrder,
  importImagesToDisk,
  listPreloadedGridSheets,
  listStoredFolders,
  loadGridMapping,
  loadStoredFolder,
  normalizeSheetGrids,
  parseJsonOnServer,
  parseMarkdownOnServer,
  pruneWorkspaceFolders,
  pruneWorkspaceImages,
  PUBLIC_PICTURE_DIR,
  saveGridMapping,
  saveItemToDisk,
  SheetGridMode,
  StoredParagraph,
  syncGeneratedImagesToPictureFolder,
  upsertStoredFolders,
} from './serverWorkspace';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const SYSTEM_INSTRUCTION = `You are a 19th-century naturalist illustrator and entomology taxonomy specialist creating rough, minimalist monochrome graphite-pencil field-notebook sketches for Jean-Henri Fabre's "Souvenirs entomologiques" (ファーブル昆虫記) YouTube narration videos.

STRICT VISUAL & COMPOSITIONAL RULES (derived from reference ch12 sketches):
1. MINIMAL SYMBOLIC SCENE: Never cram the whole paragraph. Distill the paragraph into ONE calm, symbolic visual moment (1-2 primary subjects + sparse environmental cues like 2-4 grass blades, 2-3 pebbles, or a simple burrow arch).
2. ANTI-GROTESQUE FILTER: Strictly avoid horror, gore, slime, visceral anatomy, cruel close-ups of mandibles piercing flesh, or scary macro hairiness. Render insects cleanly, calmly, and respectfully like a classic 1890s naturalist field notebook. Dung balls must be depicted as clean, smooth shaded spheres.
3. SCIENTIFIC TAXONOMY ACCURACY: Identify real species mentioned in Japanese and provide their exact Latin scientific name (学名) and accurate anatomical morphology (head, pronotum, elytra/wings, 6 legs with accurate tarsi/tibiae, antennae).
   - Example: 聖なるスカラベ -> Scarabaeus sacer (semicircular 6-toothed clypeus, 5-toothed serrated forelegs, curved hind legs, smooth oval elytra)
   - Example: コガネムシ -> Cetonia aurata (rhomboid pronotum, rounded metallic-sheen elytra)
   - Example: イトヨ -> Gasterosteus aculeatus (slender fusiform stickleback fish with 3 distinct dorsal spines)
   - Example: ガムシ -> Hydrophilus piceus (streamlined aquatic beetle with long palps)
4. CANONICAL CHARACTER LOCK:
   - If Jean-Henri Fabre (ファーブル) appears or narrates visually, inject the exact Fabre character lock provided.
   - If Favier (ファヴィエ) appears, inject the exact Favier character lock provided.
   - If Bull (ブル / 飼い犬) appears, inject the exact Bull dog character lock provided.
5. PURE WHITE BACKGROUND & TELOP SAFE MARGIN:
   - The background MUST be pure solid white (#FFFFFF) — never off-white, cream, grey paper tint, or textured paper grain. Every masterPrompt must explicitly state "isolated on a pure solid white (#FFFFFF) background, no off-white tint, no paper texture".
   - All drawing coordinates MUST stay within x: [180..1740], y: [100..755] of a 1920x1080 canvas.
   - Leave y: [780..1080] (the bottom ~28%) completely empty pure white (#FFFFFF) for YouTube subtitles/telop.
   - Leave wide airy margins on left, right, and top (65%+ pure white). Never draw a rectangular frame box.
6. GRAPHITE & WASH SVG BLUEPRINT:
   - Provide 2-6 soft watercolor wash ellipses/polygons (low opacity 0.10 to 0.34) for ground contact shadow, rock shade, or burrow interior.
   - Provide 16-38 well-crafted, anatomically recognizable SVG paths ("M ... Q ... C ..."). Use smooth quadratic/cubic Bezier curves for insect carapaces, legs, antennae, leaves, Fabre's silhouette/hat, or burrow curves.
   - Keep paths crisp, uncluttered, and never over-rendered.`;

const SCENE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    symbolicConcept: {
      type: Type.STRING,
      description: 'Concise Japanese description (15-40 chars) of the single symbolic visual motif.',
    },
    detectedCharacters: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'List any of "fabre", "favier", "bull", "companions" visually present in the scene, or empty array.',
    },
    species: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          japaneseName: { type: Type.STRING },
          scientificName: { type: Type.STRING },
          morphologyNotes: { type: Type.STRING },
        },
        required: ['japaneseName', 'scientificName', 'morphologyNotes'],
      },
      description: 'Real insects/animals featured in the scene with exact Latin scientific names.',
    },
    antiGrotesqueNotes: {
      type: Type.STRING,
      description: 'Japanese note on what grotesque or cluttered elements were omitted.',
    },
    masterPrompt: {
      type: Type.STRING,
      description: 'Complete English image-generation prompt adhering strictly to the ch12 pencil skill, canonical locks, scientific names, and bottom 25% telop margin.',
    },
    sceneLayers: {
      type: Type.OBJECT,
      properties: {
        washes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              cx: { type: Type.NUMBER },
              cy: { type: Type.NUMBER },
              rx: { type: Type.NUMBER },
              ry: { type: Type.NUMBER },
              rotation: { type: Type.NUMBER },
              opacity: { type: Type.NUMBER },
            },
            required: ['cx', 'cy', 'rx', 'ry', 'opacity'],
          },
          description: '2-6 soft grey wash ellipses strictly within y: 120..750.',
        },
        strokes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              d: { type: Type.STRING, description: 'Valid SVG path data string within x:180..1740, y:100..755' },
              width: { type: Type.NUMBER, description: 'Stroke width 1.2 to 3.4' },
              opacity: { type: Type.NUMBER, description: '0.25 to 0.92' },
              style: {
                type: Type.STRING,
                description: 'One of: contour, detail, hatch, faint',
              },
            },
            required: ['d', 'width', 'opacity', 'style'],
          },
          description: '16-38 organic SVG path strokes forming the recognizable minimalist sketch.',
        },
      },
      required: ['washes', 'strokes'],
    },
  },
  required: [
    'symbolicConcept',
    'detectedCharacters',
    'species',
    'antiGrotesqueNotes',
    'masterPrompt',
    'sceneLayers',
  ],
};

const BATCH_RESPONSE_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      id: { type: Type.STRING },
      ...SCENE_RESPONSE_SCHEMA.properties,
    },
    required: ['id', ...SCENE_RESPONSE_SCHEMA.required],
  },
};

const PLAN_BATCH_RESPONSE_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      id: { type: Type.STRING },
      symbolicConcept: SCENE_RESPONSE_SCHEMA.properties.symbolicConcept,
      detectedCharacters: SCENE_RESPONSE_SCHEMA.properties.detectedCharacters,
      species: SCENE_RESPONSE_SCHEMA.properties.species,
      antiGrotesqueNotes: SCENE_RESPONSE_SCHEMA.properties.antiGrotesqueNotes,
      masterPrompt: SCENE_RESPONSE_SCHEMA.properties.masterPrompt,
    },
    required: [
      'id',
      'symbolicConcept',
      'detectedCharacters',
      'species',
      'antiGrotesqueNotes',
      'masterPrompt',
    ],
  },
};

function extractRetrySeconds(err: unknown): number {
  const msg = (err as { message?: string })?.message || '';
  const floatMatch = msg.match(/retry in\s+([\d.]+)s/i);
  if (floatMatch) {
    return Math.min(30, Math.max(3, Math.ceil(parseFloat(floatMatch[1]))));
  }
  const jsonMatch = msg.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (jsonMatch) {
    return Math.min(30, Math.max(3, parseInt(jsonMatch[1], 10)));
  }
  return 12;
}

function isRateLimitError(err: unknown): boolean {
  const e = err as { status?: number; message?: string };
  return e?.status === 429 || (typeof e?.message === 'string' && e.message.includes('RESOURCE_EXHAUSTED'));
}

async function generateWithBackoff<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (isRateLimitError(err) && attempt < maxRetries) {
        const waitSec = extractRetrySeconds(err) + 1;
        attempt += 1;
        await new Promise((resolve) => setTimeout(resolve, waitSec * 1000));
        continue;
      }
      throw err;
    }
  }
}

async function startServer() {
  syncGeneratedImagesToPictureFolder();
  const app = express();
  app.use(express.json({ limit: '50mb' }));
  app.use(
    '/picture',
    express.static(PUBLIC_PICTURE_DIR, {
      setHeaders: (res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      },
    })
  );
  app.use('/api/workspace', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/sample-markdown', (_req, res) => {
    const samplePath = path.resolve(__dirname, 'public/assets/aistudio/01_ch01_youtube_4b3917d7.md');
    if (!fs.existsSync(samplePath)) {
      res.status(404).json({ error: 'Sample markdown file not found.' });
      return;
    }
    const content = fs.readFileSync(samplePath, 'utf-8');
    res.json({
      fileName: '01_ch01_youtube.md',
      volume: 'vol01',
      chapter: 'ch01',
      content,
    });
  });

  app.post('/api/sketch/generate', async (req, res) => {
    try {
      const { id, text, volume, chapter, fabreLock, favierLock, bullLock } = req.body ?? {};
      if (!id || !text || typeof text !== 'string') {
        res.status(400).json({ error: 'Paragraph id and text are required.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'GEMINI_API_KEY が設定されていません。Settings > Secrets パネルで API キーを確認してください。',
        });
        return;
      }

      const userPrompt = `Analyze this paragraph from Jean-Henri Fabre's Souvenirs entomologiques (${volume || 'vol01'}/${chapter || 'ch01'}, paragraph ${id}) and generate both the strict ch12-compliant prompt and the 1920x1080 naturalist pencil-sketch vector/wash blueprint.

Canonical Character Locks (inject verbatim into masterPrompt if the character appears visually):
- Fabre lock: ${fabreLock || 'Jean-Henri Fabre (late-50s 19th-century French naturalist, full thick swept-back hair on top of head — never balding or thinning — wide-brimmed dark felt country hat outdoors, rural frock coat, waistcoat, satchel)'}
- Favier lock: ${favierLock || 'Favier (wiry ~60-year-old Provençal ex-soldier gardener, thick bushy grey-white handlebar mustache, flat French cloth peasant cap / casquette, buttoned taupe-grey waistcoat over loose white linen shirt)'}
- Bull lock: ${bullLock || "Bull (Fabre's loyal medium-sized short-haired rustic French farm dog, floppy ears, alert dark eyes)"}

Paragraph Text (${id}):
"""
${text}
"""

Remember:
- Keep ALL drawing coordinates inside x: 220..1700, y: 120..745 so the bottom 25% (y: 780..1080) stays pure clean white paper for YouTube subtitles.
- Draw recognizable, clean, non-grotesque anatomy for the featured real insect/animal species or character, with minimal suggestive grass/pebble strokes around it.`;

      const response = await generateWithBackoff(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: userPrompt,
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: SCENE_RESPONSE_SCHEMA,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'モデルから空のレスポンスが返されました。' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({ id, ...parsed });
    } catch (err: unknown) {
      if (isRateLimitError(err)) {
        const retryAfterSeconds = extractRetrySeconds(err);
        res.status(429).json({
          error: `無料枠のリクエスト上限（1分あたり5回）に達しました。約${retryAfterSeconds}秒後に再試行してください。`,
          retryAfterSeconds,
        });
        return;
      }
      const errorObj = err as { status?: number; message?: string };
      const status = typeof errorObj?.status === 'number' ? errorObj.status : 500;
      const message = errorObj?.message || 'スケッチ生成中にエラーが発生しました。';
      console.error('[/api/sketch/generate] Error:', message);
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  app.post('/api/sketch/generate-batch', async (req, res) => {
    try {
      const { items, fabreLock, favierLock, bullLock } = req.body ?? {};
      if (!Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'items array is required.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'GEMINI_API_KEY が設定されていません。Settings > Secrets パネルで API キーを確認してください。',
        });
        return;
      }

      const batchItems = items.slice(0, 4);
      const formattedParagraphs = batchItems
        .map(
          (it: { id: string; text: string; volume?: string; chapter?: string }) =>
            `### ${it.id} (${it.volume || 'vol01'}/${it.chapter || 'ch01'})\n"""\n${it.text}\n"""`
        )
        .join('\n\n');

      const userPrompt = `Analyze each of the following ${batchItems.length} paragraphs from Jean-Henri Fabre's Souvenirs entomologiques and return a JSON array with one entry per paragraph (matching its exact "id").

Canonical Character Locks (inject verbatim into masterPrompt if the character appears visually):
- Fabre lock: ${fabreLock || 'Jean-Henri Fabre (late-50s 19th-century French naturalist, full thick swept-back hair on top of head — never balding or thinning — wide-brimmed dark felt country hat outdoors, rural frock coat, waistcoat, satchel)'}
- Favier lock: ${favierLock || 'Favier (wiry ~60-year-old Provençal ex-soldier gardener, thick bushy grey-white handlebar mustache, flat French cloth peasant cap / casquette, buttoned taupe-grey waistcoat over loose white linen shirt)'}
- Bull lock: ${bullLock || "Bull (Fabre's loyal medium-sized short-haired rustic French farm dog, floppy ears, alert dark eyes)"}

${formattedParagraphs}

Remember for EVERY entry:
- Keep ALL drawing coordinates inside x: 220..1700, y: 120..745 so the bottom 25% (y: 780..1080) stays pure clean white paper for YouTube subtitles.
- Draw recognizable, clean, non-grotesque anatomy for the featured real insect/animal species or character, with minimal suggestive grass/pebble strokes around it.`;

      const response = await generateWithBackoff(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: userPrompt,
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: BATCH_RESPONSE_SCHEMA,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const rawText = (response.text ?? '[]').trim();
      const parsed = JSON.parse(rawText);
      res.json({ results: Array.isArray(parsed) ? parsed : [] });
    } catch (err: unknown) {
      if (isRateLimitError(err)) {
        const retryAfterSeconds = extractRetrySeconds(err);
        res.status(429).json({
          error: `無料枠のリクエスト上限に達しました。約${retryAfterSeconds}秒後に自動再開します。`,
          retryAfterSeconds,
        });
        return;
      }
      const errorObj = err as { status?: number; message?: string };
      const status = typeof errorObj?.status === 'number' ? errorObj.status : 500;
      const message = errorObj?.message || '一括生成中にエラーが発生しました。';
      console.error('[/api/sketch/generate-batch] Error:', message);
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  app.post('/api/sketch/plan-batch', async (req, res) => {
    try {
      const { items, fabreLock, favierLock, bullLock } = req.body ?? {};
      if (!Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'items array is required.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'GEMINI_API_KEY が設定されていません。Settings > Secrets パネルで API キーを確認してください。',
        });
        return;
      }

      const batchItems = items.slice(0, 10);
      const formattedParagraphs = batchItems
        .map(
          (it: { id: string; text: string; volume?: string; chapter?: string }) =>
            `### ${it.id} (${it.volume || 'vol01'}/${it.chapter || 'ch01'})\n"""\n${it.text}\n"""`
        )
        .join('\n\n');

      const userPrompt = `Analyze each of the following ${batchItems.length} paragraphs from Jean-Henri Fabre's Souvenirs entomologiques and return a JSON array with one prompt-blueprint entry per paragraph (matching its exact "id").

Canonical Character Locks (inject verbatim into masterPrompt if the character appears visually):
- Fabre lock: ${fabreLock || 'Jean-Henri Fabre (late-50s 19th-century French naturalist, full thick swept-back hair on top of head — never balding or thinning — wide-brimmed dark felt country hat outdoors, rural frock coat, waistcoat, satchel)'}
- Favier lock: ${favierLock || 'Favier (wiry ~60-year-old Provençal ex-soldier gardener, thick bushy grey-white handlebar mustache, flat French cloth peasant cap / casquette, buttoned taupe-grey waistcoat over loose white linen shirt)'}
- Bull lock: ${bullLock || "Bull (Fabre's loyal medium-sized short-haired rustic French farm dog, floppy ears, alert dark eyes)"}

${formattedParagraphs}

Remember for EVERY entry:
- Enforce the ch12 rough monochrome graphite pencil + soft grey watercolor wash style on clean off-white paper.
- Enforce minimal symbolic scene (1-2 subjects), real Latin scientific names, anti-grotesque filter, and clean empty bottom 25% telop margin.`;

      const response = await generateWithBackoff(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: userPrompt,
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: PLAN_BATCH_RESPONSE_SCHEMA,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const rawText = (response.text ?? '[]').trim();
      const parsed = JSON.parse(rawText);
      res.json({ results: Array.isArray(parsed) ? parsed : [] });
    } catch (err: unknown) {
      if (isRateLimitError(err)) {
        const retryAfterSeconds = extractRetrySeconds(err);
        res.status(429).json({
          error: `無料枠のリクエスト上限に達しました。約${retryAfterSeconds}秒後に自動再開します。`,
          retryAfterSeconds,
        });
        return;
      }
      const errorObj = err as { status?: number; message?: string };
      const status = typeof errorObj?.status === 'number' ? errorObj.status : 500;
      const message = errorObj?.message || 'JSON設計書生成中にエラーが発生しました。';
      console.error('[/api/sketch/plan-batch] Error:', message);
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  app.get('/api/workspace/folders', (_req, res) => {
    try {
      const folders = listStoredFolders();
      res.json({ folders });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'フォルダ一覧の取得に失敗しました。',
      });
    }
  });

  app.get('/api/workspace/folder/:volume/:chapter', (req, res) => {
    try {
      const { volume, chapter } = req.params;
      const folder = loadStoredFolder(volume, chapter);
      if (!folder) {
        res.status(404).json({ error: `フォルダ ${volume}/${chapter} が見つかりません。` });
        return;
      }
      res.json(folder);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'フォルダ読み込みに失敗しました。',
      });
    }
  });

  app.post('/api/workspace/import-files', (req, res) => {
    try {
      const { files, syncRunId } = req.body ?? {};
      if (!Array.isArray(files) || files.length === 0) {
        res.status(400).json({ error: 'files array is required.' });
        return;
      }

      const collected: StoredParagraph[] = [];
      let skippedFiles = 0;

      for (const file of files as Array<{ relativePath?: string; content?: string }>) {
        const rel = String(file?.relativePath || '');
        const content = String(file?.content || '');
        if (!rel || !content) continue;

        const lower = rel.toLowerCase();
        if (lower.endsWith('.md') || lower.endsWith('.txt')) {
          const parsed = parseMarkdownOnServer(rel, content);
          if (parsed.length > 0) collected.push(...parsed);
          else skippedFiles += 1;
        } else if (lower.endsWith('.json')) {
          const parsed = parseJsonOnServer(rel, content);
          if (parsed.length > 0) collected.push(...parsed);
          else skippedFiles += 1;
        }
      }

      if (collected.length === 0) {
        if (syncRunId) {
          res.json({
            importedParagraphs: 0,
            updatedFolders: 0,
            updatedFolderKeys: [],
            skippedFiles,
            folders: listStoredFolders(),
          });
          return;
        }
        res.status(400).json({
          error:
            '有効なパラグラフ（chXX-pNNN 形式の .md またはバッチ/マニフェスト .json）が見つかりませんでした。',
        });
        return;
      }

      const overwrite = Boolean(req.body?.overwrite);
      const { updatedFolders, updatedFolderKeys } = upsertStoredFolders(
        collected,
        overwrite,
        typeof syncRunId === 'string' ? syncRunId : undefined
      );
      const folders = listStoredFolders();

      res.json({
        importedParagraphs: collected.length,
        updatedFolders,
        updatedFolderKeys,
        skippedFiles,
        folders,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'フォルダの保存に失敗しました。',
      });
    }
  });

  app.post('/api/workspace/prune-folders', (req, res) => {
    try {
      const { keepFolderKeys } = req.body ?? {};
      if (!Array.isArray(keepFolderKeys) || keepFolderKeys.length === 0) {
        res.status(400).json({ error: 'keepFolderKeys array is required.' });
        return;
      }
      const result = pruneWorkspaceFolders(keepFolderKeys.map(String));
      const folders = listStoredFolders();
      res.json({
        ...result,
        folders,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'フォルダー構成の整理に失敗しました。',
      });
    }
  });

  app.post('/api/workspace/save-item', (req, res) => {
    try {
      const body = req.body ?? {};
      if (!body.volume || !body.chapter || !body.paragraphCode) {
        res.status(400).json({ error: 'volume, chapter, paragraphCode are required.' });
        return;
      }
      saveItemToDisk(body);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'アイテム保存に失敗しました。',
      });
    }
  });

  app.post('/api/workspace/import-images', (req, res) => {
    try {
      const { images } = req.body ?? {};
      if (!Array.isArray(images) || images.length === 0) {
        res.status(400).json({ error: 'images array is required.' });
        return;
      }
      const result = importImagesToDisk(images);
      const folders = listStoredFolders();
      res.json({
        ...result,
        folders,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '画像ZIPの同期保存に失敗しました。',
      });
    }
  });

  app.post('/api/workspace/prune-images', (req, res) => {
    try {
      const { syncedByChapter, replaceAllPictures } = req.body ?? {};
      if (!syncedByChapter || typeof syncedByChapter !== 'object') {
        res.status(400).json({ error: 'syncedByChapter object is required.' });
        return;
      }
      const result = pruneWorkspaceImages(
        syncedByChapter as Record<string, string[]>,
        Boolean(replaceAllPictures)
      );
      const folders = listStoredFolders();
      res.json({
        ...result,
        folders,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '画像フォルダーの整理に失敗しました。',
      });
    }
  });

  app.get('/api/workspace/missing-queue', (req, res) => {
    try {
      const rawGrids = typeof req.query.grids === 'string' ? req.query.grids : '';
      if (rawGrids) {
        const parsedGrids: SheetGridMode[] = normalizeSheetGrids(
          rawGrids.split(',').map((s) => s.trim())
        );
        res.json(getMissingQueueInOrder(parsedGrids));
        return;
      }
      const limit = Math.min(180, Math.max(1, Number(req.query.limit) || 45));
      const mapping = getMissingQueueInOrder(limit);
      res.json(mapping);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '未生成キューの取得に失敗しました。',
      });
    }
  });

  app.get('/api/workspace/grid-mapping', (_req, res) => {
    try {
      const saved = loadGridMapping();
      const fresh = saved?.sheetGrids
        ? getMissingQueueInOrder(saved.sheetGrids)
        : getMissingQueueInOrder(45);
      res.json({
        saved,
        fresh,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '割当データの取得に失敗しました。',
      });
    }
  });

  app.post('/api/workspace/grid-mapping', (req, res) => {
    try {
      const mapping = req.body;
      if (!mapping || !Array.isArray(mapping.cells)) {
        res.status(400).json({ error: 'cells array is required.' });
        return;
      }
      const saved = saveGridMapping(mapping);
      res.json({ ok: true, mapping: saved });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : '割当データの保存に失敗しました。',
      });
    }
  });

  app.get('/api/workspace/grid-sheets', (_req, res) => {
    try {
      res.json({ sheets: listPreloadedGridSheets() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'シート一覧の取得に失敗しました。',
      });
    }
  });

  app.post('/api/workspace/inspect-grid-cells', async (req, res) => {
    try {
      const { cells } = req.body ?? {};
      if (!Array.isArray(cells) || cells.length === 0) {
        res.status(400).json({ error: 'cells array is required.' });
        return;
      }
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: 'GEMINI_API_KEY が設定されていません。' });
        return;
      }

      const targetCells = (
        cells as Array<{ cellIndex: number; key: string; base64: string }>
      ).slice(0, 16);

      const parts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [
        {
          text: `Inspect these ${targetCells.length} sliced Fabre's "Souvenirs entomologiques" illustration panels for quality issues.
Flag a panel as status: "ng" ONLY if it clearly has:
1. Unwanted visible text, letters, numbers, labels (like "VS", "1", "cm"), or watermarks inside the illustration.
2. Noticeable remaining dark grid border lines along the outer edge, broken/cropped frame, or split/doubled panel.
3. Severe character distortion or inappropriate warm/orange coloring instead of clean monochrome graphite pencil & pale wash on white.
Otherwise mark status: "ok". Provide a short Japanese reason (under 30 chars).`,
        },
      ];

      for (const c of targetCells) {
        parts.push({ text: `Panel cellIndex=${c.cellIndex} (${c.key}):` });
        parts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: c.base64,
          },
        });
      }

      const INSPECT_SCHEMA = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            cellIndex: { type: Type.NUMBER },
            status: { type: Type.STRING, description: 'ok or ng' },
            reason: { type: Type.STRING },
          },
          required: ['cellIndex', 'status', 'reason'],
        },
      };

      const response = await generateWithBackoff(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [{ role: 'user', parts }],
          config: {
            responseMimeType: 'application/json',
            responseSchema: INSPECT_SCHEMA,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '[]').trim());
      res.json({ results: Array.isArray(parsed) ? parsed : [] });
    } catch (err) {
      if (isRateLimitError(err)) {
        const retryAfterSeconds = extractRetrySeconds(err);
        res.status(429).json({
          error: `検品リクエスト上限に達しました。約${retryAfterSeconds}秒後に再試行してください。`,
          retryAfterSeconds,
        });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : '検品処理に失敗しました。',
      });
    }
  });

  app.get('/api/workspace/export-zip', (_req, res) => {
    try {
      const folders = listStoredFolders().filter((f) => f.done > 0);
      const zip = new JSZip();
      zip.file('fabre-pencil-sketch-skill.md', FABRE_SKILL_MARKDOWN);

      const promptSummary: Array<Record<string, unknown>> = [];
      let imageCount = 0;

      for (const folder of folders) {
        const loaded = loadStoredFolder(folder.volume, folder.chapter);
        if (!loaded) continue;
        for (const item of loaded.items) {
          if (item.status !== 'done' || !item.imageUrl) continue;
          const cleanUrl = item.imageUrl.split('?')[0];
          let diskPath = '';
          if (cleanUrl.startsWith('/picture/')) {
            diskPath = path.join(PUBLIC_PICTURE_DIR, cleanUrl.slice('/picture/'.length));
          } else if (cleanUrl.startsWith('/src/assets/images/')) {
            diskPath = path.resolve(__dirname, cleanUrl.slice(1));
          }
          if (!diskPath || !fs.existsSync(diskPath)) continue;

          const rawExt = path.extname(diskPath).toLowerCase().replace('.', '');
          const ext = rawExt === 'png' ? 'png' : 'jpg';
          const outPath = `picture/${item.volume}/${item.chapter}/${item.paragraphCode}.${ext}`;
          zip.file(outPath, fs.createReadStream(diskPath));
          imageCount += 1;

          promptSummary.push({
            key: item.key,
            id: item.id,
            outputPath: outPath,
            symbolicConcept: item.symbolicConcept,
            masterPrompt: item.masterPrompt,
          });
        }
      }

      if (imageCount === 0) {
        res.status(404).json({ error: '書き出し可能な完成済み画像がありません。' });
        return;
      }

      zip.file('prompts_manifest.json', JSON.stringify(promptSummary, null, 2));

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="fabre_sketches_${imageCount}.zip"`
      );
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

      zip
        .generateNodeStream({
          type: 'nodebuffer',
          streamFiles: true,
          compression: 'STORE',
        })
        .on('error', (err) => {
          console.error('[/api/workspace/export-zip] Stream error:', err);
          if (!res.headersSent) {
            res.status(500).json({ error: 'ZIPストリーム生成に失敗しました。' });
          } else {
            res.end();
          }
        })
        .pipe(res);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'ZIP一括生成に失敗しました。',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Fabre Sketch Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
