import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Check,
  Copy,
  Download,
  FileText,
  FolderArchive,
  FolderOpen,
  Grid3X3,
  ImagePlus,
  Loader2,
  Play,
  RefreshCw,
} from 'lucide-react';
import {
  CharacterReference,
  DEFAULT_CHARACTER_REFERENCES,
} from './data/fabreSkillMd';
import { GridSplitterView } from './components/GridSplitterView';
import { ReferenceGalleryView } from './components/ReferenceGalleryView';
import { SkillDocView } from './components/SkillDocView';
import { ParagraphItem, StoredFolderSummary } from './types/sketch';
import { renderGraphiteSketch } from './utils/sketchRenderer';

type NavTab = 'workspace' | 'grid3x3' | 'references' | 'skill';
type FilterTab = 'all' | 'idle' | 'done';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('grid3x3');
  const [folders, setFolders] = useState<StoredFolderSummary[]>([]);
  const [activeFolderKey, setActiveFolderKey] = useState<string>('vol01/ch02');
  const [items, setItems] = useState<ParagraphItem[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [showTelopGuide, setShowTelopGuide] = useState<boolean>(true);
  const [isExportingZip, setIsExportingZip] = useState<boolean>(false);
  const [isBatchGenerating, setIsBatchGenerating] = useState<boolean>(false);
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);
  const [globalError, setGlobalError] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [gridReloadNonce, setGridReloadNonce] = useState<number>(0);
  const [characters, setCharacters] = useState<CharacterReference[]>(DEFAULT_CHARACTER_REFERENCES);
  const [customCharImages, setCustomCharImages] = useState<Record<string, string>>({});

  const jsonFolderInputRef = useRef<HTMLInputElement | null>(null);
  const imageFolderInputRef = useRef<HTMLInputElement | null>(null);
  const canvasStageRef = useRef<HTMLDivElement | null>(null);
  const sidebarQueueRef = useRef<HTMLDivElement | null>(null);

  const scrollToParagraphImage = useCallback((targetKey: string) => {
    setTimeout(() => {
      const queueEl = sidebarQueueRef.current?.querySelector(
        `[data-para-key="${CSS.escape(targetKey)}"]`
      );
      if (queueEl && 'scrollIntoView' in queueEl) {
        (queueEl as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      if (canvasStageRef.current) {
        canvasStageRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 80);
  }, []);

  const selectFolder = useCallback(
    async (
      volume: string,
      chapter: string,
      options?: { scrollToTarget?: boolean }
    ) => {
      try {
        setGlobalError('');
        const res = await fetch(`/api/workspace/folder/${volume}/${chapter}`, {
          cache: 'no-store',
        });
        if (!res.ok) {
          throw new Error(`フォルダ ${volume}/${chapter} の読み込みに失敗しました。`);
        }
        const data = (await res.json()) as {
          folderKey: string;
          items: ParagraphItem[];
        };
        setActiveFolderKey(data.folderKey);
        const loadedItems = data.items || [];
        setItems(loadedItems);
        if (loadedItems.length > 0) {
          const nextResumeItem =
            loadedItems.find((it) => it.status !== 'done') || loadedItems[0];
          setSelectedKey(nextResumeItem.key);
          if (options?.scrollToTarget) {
            scrollToParagraphImage(nextResumeItem.key);
          }
        } else {
          setSelectedKey('');
        }
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : 'フォルダ読み込みエラーが発生しました。');
      }
    },
    [scrollToParagraphImage]
  );

  const refreshFolders = useCallback(
    async (preferredFolderKey?: string) => {
      try {
        const res = await fetch('/api/workspace/folders', { cache: 'no-store' });
        if (!res.ok) throw new Error('保存済みフォルダ一覧の取得に失敗しました。');
        const data = (await res.json()) as { folders: StoredFolderSummary[] };
        const list = data.folders || [];
        setFolders(list);
        if (list.length > 0) {
          const target =
            (preferredFolderKey
              ? list.find((f) => f.folderKey === preferredFolderKey)
              : undefined) ||
            list.find((f) => f.done > 0 && f.missing > 0) ||
            list.find((f) => f.missing > 0) ||
            list.find((f) => f.folderKey === activeFolderKey) ||
            list[0];
          await selectFolder(target.volume, target.chapter);
        }
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : '一覧取得エラーが発生しました。');
      }
    },
    [activeFolderKey, selectFolder]
  );

  useEffect(() => {
    void refreshFolders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleReloadAllAndGrid = async () => {
    setGlobalError('');
    setGridReloadNonce((n) => n + 1);
    await refreshFolders(activeFolderKey);
    try {
      const res = await fetch('/api/workspace/grid-sheets', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { sheets?: Array<{ sheetIndex: number }> };
        const sheetCount = Array.isArray(data.sheets) ? data.sheets.length : 0;
        setStatusMessage(
          sheetCount > 0
            ? `フォルダー状態と 3×3タブ画像（${sheetCount}シート）を再読み込みしました。`
            : 'フォルダー状態を最新に再読み込みしました。'
        );
        setTimeout(() => setStatusMessage(''), 4000);
      }
    } catch {
      // Non-fatal
    }
  };

  const handleUploadJsonFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setGlobalError('');
    setStatusMessage('JSON / Markdown フォルダーを読み込み、構成を同期中...');

    const uploadPayload: Array<{ relativePath: string; content: string }> = [];
    for (const file of Array.from(fileList)) {
      const lower = file.name.toLowerCase();
      if (!lower.endsWith('.json') && !lower.endsWith('.md') && !lower.endsWith('.txt')) {
        continue;
      }
      const relativeOrName =
        (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const content = await file.text();
      uploadPayload.push({ relativePath: relativeOrName, content });
    }

    if (uploadPayload.length === 0) {
      setStatusMessage('');
      setGlobalError('有効な .json または .md ファイルが見つかりませんでした。');
      if (jsonFolderInputRef.current) jsonFolderInputRef.current.value = '';
      return;
    }

    try {
      const CHUNK_SIZE = 20;
      const syncRunId = `sync_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const syncedFolderKeys = new Set<string>();
      let totalImported = 0;
      let lastFolders: StoredFolderSummary[] = [];

      for (let i = 0; i < uploadPayload.length; i += CHUNK_SIZE) {
        const slice = uploadPayload.slice(i, i + CHUNK_SIZE);
        setStatusMessage(
          `JSON / MDデータを同期中 (${Math.min(i + slice.length, uploadPayload.length)}/${uploadPayload.length} ファイル)...`
        );
        const res = await fetch('/api/workspace/import-files', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ files: slice, overwrite: true, syncRunId }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'JSON / MDデータの読み込みに失敗しました。');
        }
        totalImported += Number(data.importedParagraphs || 0);
        for (const fk of (data.updatedFolderKeys || []) as string[]) {
          syncedFolderKeys.add(fk);
        }
        lastFolders = (data.folders || []) as StoredFolderSummary[];
      }

      if (syncedFolderKeys.size === 0) {
        throw new Error(
          '有効な段落データ（volXX/chYY/pNNN または chXX-pNNN）が見つかりませんでした。'
        );
      }

      setStatusMessage('新しいフォルダー構成に合わせてワークスペースを整理中...');
      const pruneRes = await fetch('/api/workspace/prune-folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keepFolderKeys: Array.from(syncedFolderKeys) }),
      });
      if (pruneRes.ok) {
        const pruneData = (await pruneRes.json()) as { folders?: StoredFolderSummary[] };
        if (Array.isArray(pruneData.folders)) {
          lastFolders = pruneData.folders;
        }
      }

      setFolders(lastFolders);
      const preferred =
        lastFolders.find((f) => f.done > 0 && f.missing > 0) ||
        lastFolders.find((f) => f.missing > 0) ||
        lastFolders[0];
      if (preferred) {
        await selectFolder(preferred.volume, preferred.chapter);
      }
      setGridReloadNonce((n) => n + 1);
      setFilterTab('all');
      setActiveTab('workspace');
      setStatusMessage(
        `${lastFolders.length} フォルダ（${totalImported} パラグラフ）を新しい構成として同期反映しました。`
      );
      setTimeout(() => setStatusMessage(''), 5000);
    } catch (err) {
      setStatusMessage('');
      setGlobalError(err instanceof Error ? err.message : 'JSON読み込みエラーが発生しました。');
    } finally {
      if (jsonFolderInputRef.current) jsonFolderInputRef.current.value = '';
    }
  };

  const handleImportImageFolder = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setGlobalError('');
    setStatusMessage('画像フォルダーを解析して構成を同期中...');

    const [activeVol = 'vol01', activeCh = 'ch01'] = activeFolderKey.split('/');
    let rootDirName = '';

    const resolveTarget = (
      rawPath: string
    ): { volume: string; chapter: string; paragraphCode: string } | null => {
      const normalized = rawPath.replace(/\\/g, '/');
      const parts = normalized.split('/').filter(Boolean);
      if (!rootDirName && parts.length > 1) {
        rootDirName = parts[0];
      }
      const fileName = parts[parts.length - 1] || normalized;
      const parentDir = parts.length >= 2 ? parts[parts.length - 2] : '';
      const grandParentDir = parts.length >= 3 ? parts[parts.length - 3] : '';
      const baseName = fileName.replace(/\.(png|jpe?g|webp)$/i, '');

      const volMatch =
        normalized.match(/(?:^|[^a-z0-9])vol[_-]?(\d{1,2})(?:[^0-9]|$)/i) ||
        normalized.match(/第\s*(\d{1,2})\s*巻/) ||
        (grandParentDir &&
        /^(?:ch[_-]?\d{1,2}|第?\d{1,2}章|\d{1,2}_)/i.test(parentDir)
          ? grandParentDir.match(/^(\d{1,2})(?:[_-]|$)/)
          : null);

      const chMatch =
        normalized.match(/(?:^|[^a-z0-9])ch[_-]?(\d{1,2})(?:[^0-9]|$)/i) ||
        normalized.match(/第\s*(\d{1,2})\s*章/) ||
        (parentDir ? parentDir.match(/^(\d{1,2})_/) : null);

      const pMatch =
        baseName.match(/(?:^|[^a-z0-9])p(\d{1,4})(?:[^0-9]|$)/i) ||
        normalized.match(/(?:^|[^a-z0-9])p(\d{1,4})(?:[^0-9]|$)/i);

      let paragraphCode = pMatch ? `p${pMatch[1].padStart(3, '0')}` : '';
      if (!paragraphCode) {
        const numericOnly = baseName.match(/^(\d{1,4})$/);
        if (numericOnly) {
          paragraphCode = `p${numericOnly[1].padStart(3, '0')}`;
        }
      }
      if (!paragraphCode) return null;

      let chapter = chMatch ? `ch${chMatch[1].padStart(2, '0')}` : '';
      let volume = volMatch ? `vol${volMatch[1].padStart(2, '0')}` : '';

      if (!volume && chapter) {
        const sameVolMatch = folders.find(
          (f) => f.volume === activeVol && f.chapter === chapter
        );
        const anyMatch = folders.find((f) => f.chapter === chapter);
        volume = sameVolMatch?.volume || anyMatch?.volume || activeVol;
      }

      if (!volume) volume = activeVol;
      if (!chapter) chapter = activeCh;

      return { volume, chapter, paragraphCode };
    };

    type PendingImageSource =
      | {
          kind: 'file';
          volume: string;
          chapter: string;
          paragraphCode: string;
          ext: string;
          file: File;
        }
      | {
          kind: 'base64';
          volume: string;
          chapter: string;
          paragraphCode: string;
          ext: string;
          base64: string;
        };

    const pendingSources: PendingImageSource[] = [];

    try {
      for (const file of Array.from(fileList)) {
        const lower = file.name.toLowerCase();

        if (lower.endsWith('.zip')) {
          const zip = await JSZip.loadAsync(await file.arrayBuffer());
          for (const [entryPath, zipObj] of Object.entries(zip.files)) {
            if (zipObj.dir) continue;
            if (entryPath.includes('__MACOSX/') || entryPath.split('/').pop()?.startsWith('._')) {
              continue;
            }
            const extMatch = entryPath.match(/\.(png|jpe?g|webp)$/i);
            if (!extMatch) continue;
            const target = resolveTarget(entryPath);
            if (!target) continue;
            const ext = extMatch[1].toLowerCase() === 'jpeg' ? 'jpg' : extMatch[1].toLowerCase();
            const base64 = await zipObj.async('base64');
            pendingSources.push({ kind: 'base64', ...target, ext, base64 });
          }
        } else {
          const extMatch = lower.match(/\.(png|jpe?g|webp)$/i);
          if (!extMatch) continue;
          const relativeOrName =
            (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
          const target = resolveTarget(relativeOrName);
          if (!target) continue;
          const ext = extMatch[1].toLowerCase() === 'jpeg' ? 'jpg' : extMatch[1].toLowerCase();
          pendingSources.push({ kind: 'file', ...target, ext, file });
        }
      }

      if (pendingSources.length === 0) {
        setStatusMessage('');
        setGlobalError(
          '選択したフォルダー内に pNNN 形式（例: vol04/ch01/p001.jpg）の画像が見つかりませんでした。'
        );
        return;
      }

      const CHUNK_SIZE = 20;
      let totalSaved = 0;
      let totalMatched = 0;
      const touchedSet = new Set<string>();
      const touchedVolumes = new Set<string>();
      const syncedByChapter: Record<string, string[]> = {};
      let latestFolders: StoredFolderSummary[] = folders;

      for (let i = 0; i < pendingSources.length; i += CHUNK_SIZE) {
        const sliceSources = pendingSources.slice(i, i + CHUNK_SIZE);
        setStatusMessage(
          `画像を構成通り同期中 (${Math.min(i + sliceSources.length, pendingSources.length)}/${pendingSources.length} 枚)...`
        );

        const slicePayload = await Promise.all(
          sliceSources.map(async (src) => {
            let base64 = '';
            if (src.kind === 'base64') {
              base64 = src.base64;
            } else {
              const dataUrl = await new Promise<string>((resolve) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result || ''));
                reader.readAsDataURL(src.file);
              });
              base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
            }
            const fKey = `${src.volume}/${src.chapter}`;
            touchedVolumes.add(src.volume);
            if (!syncedByChapter[fKey]) syncedByChapter[fKey] = [];
            syncedByChapter[fKey].push(src.paragraphCode);

            return {
              volume: src.volume,
              chapter: src.chapter,
              paragraphCode: src.paragraphCode,
              ext: src.ext,
              base64,
            };
          })
        );

        const res = await fetch('/api/workspace/import-images', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ images: slicePayload.filter((item) => Boolean(item.base64)) }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || '画像の同期に失敗しました。');
        }
        totalSaved += Number(data.savedCount || 0);
        totalMatched += Number(data.matchedCount || 0);
        for (const f of (data.touchedFolders || []) as string[]) {
          touchedSet.add(f);
        }
        if (Array.isArray(data.folders)) {
          latestFolders = data.folders as StoredFolderSummary[];
        }
      }

      const replaceAllPictures =
        touchedVolumes.size > 1 || /^(picture|pictures|images|img|pic)$/i.test(rootDirName);
      const pruneImgRes = await fetch('/api/workspace/prune-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ syncedByChapter, replaceAllPictures }),
      });
      if (pruneImgRes.ok) {
        const pruneImgData = (await pruneImgRes.json()) as { folders?: StoredFolderSummary[] };
        if (Array.isArray(pruneImgData.folders)) {
          latestFolders = pruneImgData.folders;
        }
      }

      setFolders(latestFolders);
      setGridReloadNonce((n) => n + 1);
      setFilterTab('all');
      setActiveTab('workspace');

      const touchedList = Array.from(touchedSet);
      const inProgressTouched = latestFolders.find(
        (f) => touchedSet.has(f.folderKey) && f.missing > 0
      )?.folderKey;
      const firstMatchedTouched = latestFolders.find((f) =>
        touchedSet.has(f.folderKey)
      )?.folderKey;
      const targetFolderKey =
        inProgressTouched ||
        firstMatchedTouched ||
        touchedList[touchedList.length - 1] ||
        activeFolderKey;
      const [tVol, tCh] = targetFolderKey.split('/');
      if (tVol && tCh && latestFolders.some((f) => f.folderKey === `${tVol}/${tCh}`)) {
        await selectFolder(tVol, tCh);
      } else if (latestFolders.length > 0) {
        await selectFolder(latestFolders[0].volume, latestFolders[0].chapter);
      }

      setStatusMessage(
        `${totalSaved} 枚の画像をフォルダー構成通りに同期しました（段落一致 ${totalMatched} 件）。`
      );
      setTimeout(() => setStatusMessage(''), 7000);
    } catch (err) {
      setStatusMessage('');
      setGlobalError(
        err instanceof Error ? err.message : '画像フォルダーの読み込みに失敗しました。'
      );
    } finally {
      if (imageFolderInputRef.current) {
        imageFolderInputRef.current.value = '';
      }
    }
  };

  const handleExportZip = async () => {
    setIsExportingZip(true);
    setGlobalError('');
    try {
      const res = await fetch('/api/workspace/export-zip', { cache: 'no-store' });
      if (!res.ok) {
        let errMsg = 'ZIP作成に失敗しました。';
        try {
          const errJson = (await res.json()) as { error?: string };
          if (errJson?.error) errMsg = errJson.error;
        } catch {
          // Ignore non-JSON error body
        }
        throw new Error(errMsg);
      }

      const disposition = res.headers.get('Content-Disposition') || '';
      const fileMatch = disposition.match(/filename="?([^"]+)"?/i);
      const fileName =
        fileMatch?.[1] || `fabre_sketches_${totalDoneAcrossAll || 'all'}.zip`;

      const blob = await res.blob();
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = fileName;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(dlUrl), 60000);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'ZIP作成に失敗しました。');
    } finally {
      setIsExportingZip(false);
    }
  };

  const generateSingleSketch = async (item: ParagraphItem) => {
    setItems((prev) =>
      prev.map((it) => (it.key === item.key ? { ...it, status: 'generating', errorMessage: undefined } : it))
    );
    setGlobalError('');
    try {
      const fabreLock = characters.find((c) => c.id === 'fabre')?.lockPrompt;
      const favierLock = characters.find((c) => c.id === 'favier')?.lockPrompt;
      const bullLock = characters.find((c) => c.id === 'bull')?.lockPrompt;

      const res = await fetch('/api/sketch/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: item.id,
          text: item.text,
          volume: item.volume,
          chapter: item.chapter,
          fabreLock,
          favierLock,
          bullLock,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || '生成に失敗しました。');
      }

      const rendered = renderGraphiteSketch(item.id, data.sceneLayers || {});
      await fetch('/api/workspace/save-item', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          volume: item.volume,
          chapter: item.chapter,
          paragraphCode: item.paragraphCode,
          symbolicConcept: data.symbolicConcept,
          detectedCharacters: data.detectedCharacters,
          species: data.species,
          antiGrotesqueNotes: data.antiGrotesqueNotes,
          masterPrompt: data.masterPrompt,
          pngDataUrl: rendered.pngDataUrl,
        }),
      });

      setItems((prev) =>
        prev.map((it) =>
          it.key === item.key
            ? {
                ...it,
                ...data,
                status: 'done',
                pngDataUrl: rendered.pngDataUrl,
                svgString: rendered.svgString,
              }
            : it
        )
      );
      void refreshFolders(activeFolderKey);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '生成エラー';
      setItems((prev) =>
        prev.map((it) => (it.key === item.key ? { ...it, status: 'error', errorMessage: msg } : it))
      );
      setGlobalError(msg);
    }
  };

  const handleBatchGenerateMissing = async () => {
    const missing = items.filter((it) => it.status !== 'done');
    if (missing.length === 0) return;
    setIsBatchGenerating(true);
    for (const item of missing) {
      await generateSingleSketch(item);
    }
    setIsBatchGenerating(false);
  };

  const filteredItems = useMemo(() => {
    if (filterTab === 'idle') return items.filter((it) => it.status !== 'done');
    if (filterTab === 'done') return items.filter((it) => it.status === 'done');
    return items;
  }, [items, filterTab]);

  const selectedItem = useMemo(
    () => items.find((it) => it.key === selectedKey) || items[0] || null,
    [items, selectedKey]
  );

  const totalDoneAcrossAll = useMemo(
    () => folders.reduce((sum, f) => sum + f.done, 0),
    [folders]
  );

  return (
    <div className="min-h-screen bg-[#F6F6F4] text-[#18181B]">
      <header className="sticky top-0 z-20 bg-white border-b border-[#DCDCD6]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-8 min-w-0">
            <span className="font-bold text-base tracking-tight text-[#18181B] whitespace-nowrap shrink-0">
              Fabre Sketch Studio
            </span>

            <nav
              aria-label="メインナビゲーション"
              className="hidden lg:flex items-center gap-6 text-sm font-medium text-[#52525B]"
            >
              <button
                type="button"
                onClick={() => setActiveTab('workspace')}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'workspace'
                    ? 'text-[#18181B] border-b-2 border-[#18181B]'
                    : 'hover:text-[#18181B]'
                }`}
              >
                一括生成ワークスペース
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('grid3x3')}
                className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'grid3x3'
                    ? 'text-[#18181B] border-b-2 border-[#18181B]'
                    : 'hover:text-[#18181B]'
                }`}
              >
                <Grid3X3 className="w-3.5 h-3.5" />
                3×3分割・格納
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('references')}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'references'
                    ? 'text-[#18181B] border-b-2 border-[#18181B]'
                    : 'hover:text-[#18181B]'
                }`}
              >
                キャラクター & スタイル
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('skill')}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'skill'
                    ? 'text-[#18181B] border-b-2 border-[#18181B]'
                    : 'hover:text-[#18181B]'
                }`}
              >
                スキル仕様書
              </button>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleReloadAllAndGrid}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#18181B] bg-[#F6F6F4] hover:bg-[#ECECE8] border border-[#DCDCD6] rounded-md transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              再読み込み
            </button>
            <button
              type="button"
              onClick={handleExportZip}
              disabled={isExportingZip || totalDoneAcrossAll === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] disabled:opacity-40 rounded-md transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {isExportingZip ? 'ZIP作成中...' : `ZIP一括取得 (${totalDoneAcrossAll})`}
            </button>
          </div>
        </div>

        <nav
          aria-label="コンパクトナビゲーション"
          className="lg:hidden border-t border-[#ECECE8] px-4 sm:px-6 flex items-center gap-5 overflow-x-auto text-xs sm:text-sm font-medium text-[#52525B]"
        >
          <button
            type="button"
            onClick={() => setActiveTab('workspace')}
            className={`py-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'workspace'
                ? 'text-[#18181B] border-b-2 border-[#18181B]'
                : 'hover:text-[#18181B]'
            }`}
          >
            一括生成ワークスペース
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('grid3x3')}
            className={`inline-flex items-center gap-1.5 py-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'grid3x3'
                ? 'text-[#18181B] border-b-2 border-[#18181B]'
                : 'hover:text-[#18181B]'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            3×3分割・格納
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('references')}
            className={`py-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'references'
                ? 'text-[#18181B] border-b-2 border-[#18181B]'
                : 'hover:text-[#18181B]'
            }`}
          >
            キャラクター & スタイル
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('skill')}
            className={`py-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'skill'
                ? 'text-[#18181B] border-b-2 border-[#18181B]'
                : 'hover:text-[#18181B]'
            }`}
          >
            スキル仕様書
          </button>
        </nav>
      </header>

      <input
        ref={jsonFolderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={(e) => void handleUploadJsonFiles(e.target.files)}
      />
      <input
        ref={imageFolderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={(e) => void handleImportImageFolder(e.target.files)}
      />

      {statusMessage && (
        <div className="max-w-[1440px] mx-auto px-6 pt-4">
          <div className="bg-white border border-[#DCDCD6] rounded-md px-4 py-2.5 text-xs text-[#18181B]">
            {statusMessage}
          </div>
        </div>
      )}

      {globalError && (
        <div className="max-w-[1440px] mx-auto px-6 pt-4">
          <div className="bg-white border border-[#DC2626] rounded-md px-4 py-2.5 text-xs text-[#DC2626]">
            {globalError}
          </div>
        </div>
      )}

      {activeTab === 'workspace' && (
        <div className="max-w-[1440px] mx-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <aside className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-[#DCDCD6] rounded-lg p-4 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => jsonFolderInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] rounded-md transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  JSON/MD同期
                </button>
                <button
                  type="button"
                  onClick={() => imageFolderInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#18181B] bg-[#F6F6F4] hover:bg-[#ECECE8] border border-[#DCDCD6] rounded-md transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  画像フォルダー同期
                </button>
              </div>

              <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                {folders.map((folder) => {
                  const active = folder.folderKey === activeFolderKey;
                  return (
                    <button
                      key={folder.folderKey}
                      type="button"
                      onClick={() => void selectFolder(folder.volume, folder.chapter)}
                      className={`w-full text-left px-3 py-2 rounded-md border text-xs transition-colors cursor-pointer ${
                        active
                          ? 'border-[#18181B] bg-[#F6F6F4]'
                          : 'border-transparent hover:bg-[#F6F6F4]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono-tabular">
                        <span className="font-semibold text-[#18181B]">{folder.folderKey}</span>
                        <span className="text-[#52525B]">
                          {folder.done} / {folder.total}
                        </span>
                      </div>
                      <div className="truncate text-[11px] text-[#71717A] mt-0.5">
                        {folder.chapterTitle}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="bg-white border border-[#DCDCD6] rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 bg-[#F6F6F4] p-1 rounded-md border border-[#DCDCD6]">
                  {(
                    [
                      ['all', 'すべて'],
                      ['idle', '未生成'],
                      ['done', '完了'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFilterTab(val)}
                      className={`px-2.5 py-1 text-xs rounded transition-colors cursor-pointer ${
                        filterTab === val ? 'bg-[#18181B] text-white' : 'text-[#52525B]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => void handleBatchGenerateMissing()}
                  disabled={isBatchGenerating || items.every((i) => i.status === 'done')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] disabled:opacity-40 rounded-md transition-colors cursor-pointer"
                >
                  {isBatchGenerating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  一括下絵
                </button>
              </div>

              <div ref={sidebarQueueRef} className="space-y-1.5 max-h-[55vh] overflow-y-auto pr-1">
                {filteredItems.map((it) => {
                  const active = selectedItem?.key === it.key;
                  return (
                    <button
                      key={it.key}
                      data-para-key={it.key}
                      type="button"
                      onClick={() => setSelectedKey(it.key)}
                      className={`w-full text-left p-2.5 rounded-md border text-xs transition-colors cursor-pointer ${
                        active
                          ? 'border-[#18181B] bg-[#F6F6F4]'
                          : 'border-[#E4E4E0] bg-white hover:bg-[#F6F6F4]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono-tabular">
                        <span className="font-semibold text-[#18181B]">{it.id}</span>
                        <span
                          className={`text-[11px] ${
                            it.status === 'done' ? 'text-[#16A34A]' : 'text-[#71717A]'
                          }`}
                        >
                          {it.status === 'done'
                            ? '完了'
                            : it.status === 'generating'
                            ? '生成中'
                            : '未生成'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#52525B] line-clamp-2 mt-1">{it.text}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>

          <main className="lg:col-span-8 space-y-5">
            {selectedItem ? (
              <div className="bg-white border border-[#DCDCD6] rounded-lg p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCDCD6] pb-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-[#71717A] font-mono-tabular">
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>{selectedItem.key}</span>
                    </div>
                    <h2 className="text-lg font-semibold text-[#18181B] mt-0.5">
                      {selectedItem.chapterTitle}
                    </h2>
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs text-[#52525B] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showTelopGuide}
                        onChange={(e) => setShowTelopGuide(e.target.checked)}
                        className="accent-[#18181B]"
                      />
                      テロップ余白ガイド(下25%)
                    </label>
                    <button
                      type="button"
                      onClick={() => void generateSingleSketch(selectedItem)}
                      disabled={selectedItem.status === 'generating'}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] disabled:opacity-40 rounded-md transition-colors cursor-pointer"
                    >
                      {selectedItem.status === 'generating' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FolderArchive className="w-3.5 h-3.5" />
                      )}
                      下絵＆設計生成
                    </button>
                  </div>
                </div>

                <div
                  ref={canvasStageRef}
                  className="relative aspect-video w-full bg-white border border-[#DCDCD6] rounded-md overflow-hidden flex items-center justify-center"
                >
                  {selectedItem.pngDataUrl || selectedItem.imageUrl ? (
                    <img
                      src={selectedItem.pngDataUrl || selectedItem.imageUrl}
                      alt={selectedItem.key}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain bg-white"
                    />
                  ) : (
                    <span className="text-xs text-[#71717A]">
                      未生成（3×3分割タブまたは「下絵＆設計生成」から作成できます）
                    </span>
                  )}

                  {showTelopGuide && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[25%] border-t border-dashed border-[#A1A1AA]/70 bg-[#18181B]/[0.02] flex items-end justify-end p-2">
                      <span className="text-[10px] font-mono-tabular text-[#71717A]">
                        TELOP SAFE MARGIN (25%)
                      </span>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#52525B]">本文テキスト</h3>
                  <p className="text-sm leading-relaxed text-[#18181B] whitespace-pre-wrap">
                    {selectedItem.text}
                  </p>
                </div>

                {selectedItem.masterPrompt && (
                  <div className="space-y-1.5 border-t border-[#ECECE8] pt-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#52525B]">
                        Master Prompt
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(selectedItem.masterPrompt || '');
                          setCopiedPrompt(true);
                          setTimeout(() => setCopiedPrompt(false), 1500);
                        }}
                        className="inline-flex items-center gap-1 text-xs text-[#52525B] hover:text-[#18181B] cursor-pointer"
                      >
                        {copiedPrompt ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedPrompt ? 'コピー済' : 'コピー'}
                      </button>
                    </div>
                    <pre className="text-xs font-mono-tabular bg-[#F6F6F4] border border-[#DCDCD6] rounded p-3 whitespace-pre-wrap">
                      {selectedItem.masterPrompt}
                    </pre>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white border border-[#DCDCD6] rounded-lg p-12 text-center text-sm text-[#71717A]">
                左側からフォルダーを選択するか、JSON/MDフォルダーを同期してください。
              </div>
            )}
          </main>

          {items.length > 0 && (
            <section
              aria-label="一括生成ワークスペース サムネイル一覧"
              className="lg:col-span-12 bg-white border border-[#DCDCD6] rounded-lg p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECECE8] pb-3">
                <div className="flex items-center gap-2.5">
                  <h3 className="text-sm font-semibold text-[#18181B]">
                    サムネイル一覧
                  </h3>
                  <span className="text-xs font-mono-tabular text-[#71717A]">
                    {activeFolderKey}
                  </span>
                </div>
                <span className="text-xs font-mono-tabular text-[#52525B]">
                  生成済 {items.filter((it) => Boolean(it.pngDataUrl || it.imageUrl)).length} / {items.length} 件
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                {items.map((it) => {
                  const thumbSrc = it.pngDataUrl || it.imageUrl;
                  const active = selectedItem?.key === it.key;
                  return (
                    <button
                      key={it.key}
                      type="button"
                      onClick={() => {
                        setSelectedKey(it.key);
                        scrollToParagraphImage(it.key);
                      }}
                      className={`group text-left rounded-md border p-2 transition-colors cursor-pointer ${
                        active
                          ? 'border-[#18181B] ring-1 ring-[#18181B] bg-[#F6F6F4]'
                          : 'border-[#E4E4E0] bg-white hover:border-[#A1A1AA] hover:bg-[#F6F6F4]'
                      }`}
                    >
                      <div className="aspect-video w-full rounded border border-[#E4E4E0] bg-white overflow-hidden flex items-center justify-center">
                        {thumbSrc ? (
                          <img
                            src={thumbSrc}
                            alt={it.key}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain bg-white"
                          />
                        ) : (
                          <span className="text-[10px] text-[#A1A1AA]">未生成</span>
                        )}
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-1 font-mono-tabular text-[11px]">
                        <span className="font-semibold text-[#18181B] truncate">
                          {it.paragraphCode || it.id}
                        </span>
                        <span
                          className={
                            it.status === 'done' ? 'text-[#16A34A]' : 'text-[#71717A]'
                          }
                        >
                          {it.status === 'done'
                            ? '完了'
                            : it.status === 'generating'
                            ? '生成中'
                            : '未生成'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[10px] text-[#71717A] line-clamp-1">
                        {it.text}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {activeTab === 'grid3x3' && (
        <GridSplitterView
          refreshNonce={gridReloadNonce}
          onSyncedImages={async () => {
            await refreshFolders(activeFolderKey);
          }}
        />
      )}

      {activeTab === 'references' && (
        <ReferenceGalleryView
          characters={characters}
          customCharImages={customCharImages}
          onUpdateCharacterLock={(id, lockPrompt) =>
            setCharacters((prev) =>
              prev.map((c) => (c.id === id ? { ...c, lockPrompt } : c))
            )
          }
          onUploadCharacterImage={(id, dataUrl) =>
            setCustomCharImages((prev) => ({ ...prev, [id]: dataUrl }))
          }
          onResetCharacter={(id) =>
            setCustomCharImages((prev) => {
              const next = { ...prev };
              delete next[id];
              return next;
            })
          }
        />
      )}

      {activeTab === 'skill' && <SkillDocView />}
    </div>
  );
}
