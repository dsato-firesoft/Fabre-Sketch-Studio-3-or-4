import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Grid3X3,
  ImagePlus,
  RefreshCw,
  Scissors,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  GridBatchMapping,
  GridCellAssignment,
  SheetGridMode,
} from '../types/sketch';
import {
  processSingleReplacementImage,
  sliceGridSheetImage,
  SlicedCellResult,
} from '../utils/gridSlicer';

interface CellInspectionResult {
  status: 'ok' | 'ng';
  reason: string;
}

interface SheetSlotState {
  sheetIndex: number; // 1..5
  gridSize: SheetGridMode;
  fileName: string;
  previewSrc: string;
  slicedCells: SlicedCellResult[];
  syncedKeys: Set<string>;
  inspections: Record<number, CellInspectionResult>;
  isInspecting?: boolean;
}

interface GridSplitterViewProps {
  refreshNonce?: number;
  onSyncedImages: () => Promise<void>;
}

const MAX_SHEETS = 5;
const DEFAULT_SHEET_GRIDS: SheetGridMode[] = ['3x3', '4x4', '4x3', '3x3', '4x4'];

function inferGridSizeFromFileName(fileName: string): SheetGridMode | null {
  if (/4x4/i.test(fileName)) return '4x4';
  if (/4x3/i.test(fileName)) return '4x3';
  if (/3x3/i.test(fileName)) return '3x3';
  return null;
}

function getGridDimensions(mode: SheetGridMode): { cols: number; rows: number; count: number } {
  if (mode === '4x4') return { cols: 4, rows: 4, count: 16 };
  if (mode === '4x3') return { cols: 4, rows: 3, count: 12 };
  return { cols: 3, rows: 3, count: 9 };
}

export const GridSplitterView: React.FC<GridSplitterViewProps> = ({
  refreshNonce = 0,
  onSyncedImages,
}) => {
  const [mapping, setMapping] = useState<GridBatchMapping>({
    version: 1,
    gridSize: 'mixed',
    sheetGrids: [...DEFAULT_SHEET_GRIDS],
    maxSheets: MAX_SHEETS,
    createdAt: new Date().toISOString(),
    sourceRule: 'ch01-p001_ascending_missing_only',
    totalAssigned: 0,
    cells: [],
  });

  const [sheets, setSheets] = useState<SheetSlotState[]>(() =>
    Array.from({ length: MAX_SHEETS }, (_, i) => ({
      sheetIndex: i + 1,
      gridSize: DEFAULT_SHEET_GRIDS[i],
      fileName: '',
      previewSrc: '',
      slicedCells: [],
      syncedKeys: new Set<string>(),
      inspections: {},
      isInspecting: false,
    }))
  );

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');

  const multiSheetInputRef = useRef<HTMLInputElement | null>(null);
  const replacementTargetRef = useRef<{ sheetIndex: number; cellIndex: number } | null>(null);
  const singleReplacementInputRef = useRef<HTMLInputElement | null>(null);

  const loadSheetsAndMapping = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage('');
    try {
      const [mapRes, sheetsRes] = await Promise.all([
        fetch('/api/workspace/grid-mapping', { cache: 'no-store' }),
        fetch('/api/workspace/grid-sheets', { cache: 'no-store' }),
      ]);

      let chosenMapping: GridBatchMapping | null = null;
      if (mapRes.ok) {
        const data = (await mapRes.json()) as {
          saved: GridBatchMapping | null;
          fresh: GridBatchMapping;
        };
        chosenMapping =
          data.saved && data.saved.cells.length > 0 ? data.saved : data.fresh;
        if (chosenMapping) setMapping(chosenMapping);
      }

      if (sheetsRes.ok) {
        const sData = (await sheetsRes.json()) as {
          sheets: Array<{
            sheetIndex: number;
            fileName: string;
            url: string;
            gridSize?: SheetGridMode;
          }>;
        };
        const serverSheets = Array.isArray(sData.sheets) ? sData.sheets : [];

        setSheets(
          Array.from({ length: MAX_SHEETS }, (_, i) => {
            const idx = i + 1;
            const match = serverSheets.find((s) => s.sheetIndex === idx);
            const mappingCellCount = chosenMapping
              ? chosenMapping.cells.filter((c) => c.sheetIndex === idx).length
              : 0;
            const fromMapping = chosenMapping?.sheetGrids?.[i];
            const fromFile = match?.fileName
              ? inferGridSizeFromFileName(match.fileName)
              : null;
            const resolvedGrid: SheetGridMode =
              match?.gridSize ||
              fromFile ||
              fromMapping ||
              (mappingCellCount > 12
                ? '4x4'
                : mappingCellCount > 9
                ? '4x3'
                : DEFAULT_SHEET_GRIDS[i]);

            return {
              sheetIndex: idx,
              gridSize: resolvedGrid,
              fileName: match?.fileName || '',
              previewSrc: match?.url || '',
              slicedCells: [],
              syncedKeys: new Set<string>(),
              inspections: {},
              isInspecting: false,
            };
          })
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'シート構成の読み込みに失敗しました。'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSheetsAndMapping();
  }, [loadSheetsAndMapping, refreshNonce]);

  const handleToggleSheetGridMode = async (sheetIndex: number, nextMode: SheetGridMode) => {
    const nextGrids: SheetGridMode[] = sheets.map((s) =>
      s.sheetIndex === sheetIndex ? nextMode : s.gridSize
    );

    setSheets((prev) =>
      prev.map((slot) =>
        slot.sheetIndex === sheetIndex
          ? {
              ...slot,
              gridSize: nextMode,
              slicedCells: [],
              inspections: {},
            }
          : slot
      )
    );

    try {
      const res = await fetch(
        `/api/workspace/missing-queue?grids=${encodeURIComponent(nextGrids.join(','))}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const updated = (await res.json()) as GridBatchMapping;
        setMapping(updated);
        setStatusMessage(
          `シート ${sheetIndex} を ${nextMode} に切り替え、割当を再計算しました（合計 ${updated.totalAssigned} コマ）。`
        );
      }
    } catch {
      // ignore background queue refresh error
    }
  };

  const handleUploadLocalSheets = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = Array.from(files)
      .filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .slice(0, MAX_SHEETS);

    if (picked.length === 0) return;

    const loaded = await Promise.all(
      picked.map(
        (file) =>
          new Promise<{ name: string; dataUrl: string }>((resolve) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve({ name: file.name, dataUrl: String(reader.result || '') });
            reader.readAsDataURL(file);
          })
      )
    );

    const updatedGrids: SheetGridMode[] = sheets.map((slot, idx) => {
      const entry = loaded[idx];
      if (!entry) return slot.gridSize;
      return inferGridSizeFromFileName(entry.name) || slot.gridSize;
    });

    setSheets((prev) =>
      prev.map((slot, idx) => {
        const entry = loaded[idx];
        if (!entry) return slot;
        const detectedGrid = inferGridSizeFromFileName(entry.name) || slot.gridSize;
        return {
          ...slot,
          gridSize: detectedGrid,
          fileName: entry.name,
          previewSrc: entry.dataUrl,
          slicedCells: [],
          syncedKeys: new Set<string>(),
          inspections: {},
        };
      })
    );

    try {
      const res = await fetch(
        `/api/workspace/missing-queue?grids=${encodeURIComponent(updatedGrids.join(','))}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const nextMap = (await res.json()) as GridBatchMapping;
        setMapping(nextMap);
      }
    } catch {
      // ignore queue refresh error
    }

    setStatusMessage(`${loaded.length}枚のシート画像を読み込みました。`);
    if (multiSheetInputRef.current) multiSheetInputRef.current.value = '';
  };

  const sliceSingleSheet = async (slot: SheetSlotState): Promise<SlicedCellResult[]> => {
    const { cols, rows } = getGridDimensions(slot.gridSize);
    return sliceGridSheetImage(slot.previewSrc, {
      cols,
      rows,
      trimRatio: cols >= 4 ? 0.025 : 0.022,
      outputWidth: 1920,
      outputHeight: 1080,
      reserveBottomMargin: true,
      enforcePureWhite: true,
      sharpenAmount: 0.45,
      contrastBoost: 0.24,
      removeBorderLines: true,
    });
  };

  const handleInspectSheet = async (sheetIndex: number) => {
    const targetSlot = sheets.find((s) => s.sheetIndex === sheetIndex);
    if (!targetSlot || !targetSlot.previewSrc) return;

    setErrorMessage('');
    setSheets((prev) =>
      prev.map((s) =>
        s.sheetIndex === sheetIndex ? { ...s, isInspecting: true } : s
      )
    );

    try {
      let cellsToInspect = targetSlot.slicedCells;
      if (cellsToInspect.length === 0) {
        setStatusMessage(`シート ${sheetIndex} を切り出し・枠線除去後にAI検品しています...`);
        cellsToInspect = await sliceSingleSheet(targetSlot);
        setSheets((prev) =>
          prev.map((s) =>
            s.sheetIndex === sheetIndex ? { ...s, slicedCells: cellsToInspect } : s
          )
        );
      } else {
        setStatusMessage(`シート ${sheetIndex} の ${cellsToInspect.length} コマをAI検品中...`);
      }

      const payloadCells = cellsToInspect.map((cell) => {
        const assignment = mapping.cells.find(
          (m) => m.sheetIndex === sheetIndex && m.cellIndex === cell.cellIndex
        );
        return {
          cellIndex: cell.cellIndex,
          key: assignment?.key || `s${sheetIndex}_c${cell.cellIndex}`,
          base64: cell.base64,
        };
      });

      const res = await fetch('/api/workspace/inspect-grid-cells', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cells: payloadCells }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'AI検品に失敗しました。');
      }

      const results = Array.isArray(data.results)
        ? (data.results as Array<{ cellIndex: number; status: string; reason: string }>)
        : [];
      const nextInspections: Record<number, CellInspectionResult> = {};
      let ngCount = 0;

      for (const r of results) {
        const status: 'ok' | 'ng' = String(r.status).toLowerCase() === 'ng' ? 'ng' : 'ok';
        if (status === 'ng') ngCount += 1;
        nextInspections[Number(r.cellIndex)] = {
          status,
          reason: String(r.reason || ''),
        };
      }

      setSheets((prev) =>
        prev.map((s) =>
          s.sheetIndex === sheetIndex
            ? { ...s, inspections: nextInspections, isInspecting: false }
            : s
        )
      );

      setStatusMessage(
        ngCount > 0
          ? `シート ${sheetIndex} のAI検品完了: 要確認(NG) ${ngCount} コマを検出しました。「差し替え」で個別修正できます。`
          : `シート ${sheetIndex} のAI検品完了: 全 ${cellsToInspect.length} コマに問題はありませんでした。`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'AI検品中にエラーが発生しました。');
      setSheets((prev) =>
        prev.map((s) =>
          s.sheetIndex === sheetIndex ? { ...s, isInspecting: false } : s
        )
      );
    }
  };

  const triggerCellReplacement = (sheetIndex: number, cellIndex: number) => {
    replacementTargetRef.current = { sheetIndex, cellIndex };
    singleReplacementInputRef.current?.click();
  };

  const handleReplacementFilePicked = async (files: FileList | null) => {
    const target = replacementTargetRef.current;
    if (!target || !files || files.length === 0) return;

    const file = files[0];
    if (singleReplacementInputRef.current) singleReplacementInputRef.current.value = '';

    try {
      const rawDataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });

      const processed = await processSingleReplacementImage(rawDataUrl, {
        trimRatio: 0.015,
        outputWidth: 1920,
        outputHeight: 1080,
        reserveBottomMargin: true,
        enforcePureWhite: true,
        sharpenAmount: 0.45,
        contrastBoost: 0.24,
        removeBorderLines: true,
      });

      const slot = sheets.find((s) => s.sheetIndex === target.sheetIndex);
      const { cols } = getGridDimensions(slot?.gridSize || '3x3');
      const row = Math.ceil(target.cellIndex / cols);
      const col = ((target.cellIndex - 1) % cols) + 1;

      const assignment = mapping.cells.find(
        (m) => m.sheetIndex === target.sheetIndex && m.cellIndex === target.cellIndex
      );

      let savedImmediately = false;
      if (assignment?.volume && assignment?.chapter && assignment?.paragraphCode) {
        const res = await fetch('/api/workspace/import-images', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            images: [
              {
                volume: assignment.volume,
                chapter: assignment.chapter,
                paragraphCode: assignment.paragraphCode,
                ext: 'jpg',
                base64: processed.base64,
              },
            ],
          }),
        });
        if (res.ok) {
          savedImmediately = true;
          await onSyncedImages();
        }
      }

      setSheets((prev) =>
        prev.map((s) => {
          if (s.sheetIndex !== target.sheetIndex) return s;
          const hasExisting = s.slicedCells.some((c) => c.cellIndex === target.cellIndex);
          const nextCell: SlicedCellResult = {
            cellIndex: target.cellIndex,
            row,
            col,
            dataUrl: processed.dataUrl,
            base64: processed.base64,
          };
          const nextSliced = hasExisting
            ? s.slicedCells.map((c) => (c.cellIndex === target.cellIndex ? nextCell : c))
            : [...s.slicedCells, nextCell].sort((a, b) => a.cellIndex - b.cellIndex);

          const nextSynced = new Set(s.syncedKeys);
          if (savedImmediately && assignment?.key) {
            nextSynced.add(assignment.key);
          }

          return {
            ...s,
            slicedCells: nextSliced,
            syncedKeys: nextSynced,
            inspections: {
              ...s.inspections,
              [target.cellIndex]: { status: 'ok', reason: '差し替え済' },
            },
          };
        })
      );

      setStatusMessage(
        assignment?.key
          ? `${assignment.key} のコマを差し替え・純白1920×1080補正${savedImmediately ? '・フォルダ反映' : ''}しました。`
          : `シート${target.sheetIndex} コマ${target.cellIndex} を差し替えました。`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '個別コマの差し替えに失敗しました。');
    }
  };

  const handleCutScaleAndStoreAll = async () => {
    const activeSheets = sheets.filter((s) => Boolean(s.previewSrc));
    if (activeSheets.length === 0) {
      setErrorMessage(
        'シート画像が読み込まれていません。「再読み込み」または「シート画像読込」をお試しください。'
      );
      return;
    }

    setIsProcessing(true);
    setErrorMessage('');
    try {
      setStatusMessage(
        `${activeSheets.length}枚のシートを分割・枠線除去・線画補正・1920×1080純白拡大中...`
      );

      const slicedSheets = await Promise.all(
        sheets.map(async (slot) => {
          if (!slot.previewSrc) return slot;
          const sliced = await sliceSingleSheet(slot);
          return {
            ...slot,
            slicedCells: sliced,
          };
        })
      );

      setSheets(slicedSheets);

      const uploadQueue: Array<{
        volume: string;
        chapter: string;
        paragraphCode: string;
        key: string;
        ext: string;
        base64: string;
      }> = [];

      for (const slot of slicedSheets) {
        for (const cell of slot.slicedCells) {
          const assignment = mapping.cells.find(
            (m) => m.sheetIndex === slot.sheetIndex && m.cellIndex === cell.cellIndex
          );
          if (assignment?.volume && assignment?.chapter && assignment?.paragraphCode) {
            uploadQueue.push({
              volume: assignment.volume,
              chapter: assignment.chapter,
              paragraphCode: assignment.paragraphCode,
              key: assignment.key,
              ext: 'jpg',
              base64: cell.base64,
            });
          }
        }
      }

      if (uploadQueue.length === 0) {
        setErrorMessage('割当先の段落が見つかりません。「再読み込み」を押して割当を取得してください。');
        return;
      }

      const CHUNK_SIZE = 16;
      let totalSaved = 0;
      const storedKeySet = new Set<string>();

      for (let i = 0; i < uploadQueue.length; i += CHUNK_SIZE) {
        const slice = uploadQueue.slice(i, i + CHUNK_SIZE);
        setStatusMessage(
          `拡大済み画像をフォルダーへ格納中 (${Math.min(i + slice.length, uploadQueue.length)}/${uploadQueue.length} 枚)...`
        );

        const res = await fetch('/api/workspace/import-images', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            images: slice.map(({ volume, chapter, paragraphCode, ext, base64 }) => ({
              volume,
              chapter,
              paragraphCode,
              ext,
              base64,
            })),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'フォルダーへの格納に失敗しました。');
        }
        totalSaved += Number(data.savedCount || 0);
        for (const entry of slice) {
          storedKeySet.add(entry.key);
        }
      }

      setSheets((prev) =>
        prev.map((slot) => ({
          ...slot,
          syncedKeys: storedKeySet,
        }))
      );

      await onSyncedImages();

      setStatusMessage(
        `${totalSaved} 枚の画像をカット（枠線除去・線画コントラスト補正）・1920×1080拡大し、各フォルダー格納と一括生成ワークスペースへの反映を完了しました。`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '分割・格納処理に失敗しました。');
    } finally {
      setIsProcessing(false);
    }
  };

  const loadedCount = sheets.filter((s) => Boolean(s.previewSrc)).length;
  const totalAssignedReady = sheets.reduce((sum, slot) => {
    if (!slot.previewSrc) return sum;
    const count = mapping.cells.filter((c) => c.sheetIndex === slot.sheetIndex).length;
    return sum + count;
  }, 0);
  const totalConfiguredCapacity = sheets.reduce(
    (sum, s) => sum + getGridDimensions(s.gridSize).count,
    0
  );

  return (
    <div className="max-w-[1440px] mx-auto p-6 space-y-5">
      <input
        ref={singleReplacementInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => handleReplacementFilePicked(e.target.files)}
      />

      {/* Minimal Action Bar */}
      <div className="bg-white border border-[#DCDCD6] rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Grid3X3 className="w-4 h-4 text-[#18181B]" />
            <h1 className="text-base font-bold text-[#18181B]">
              3×3 / 4×4 混在シート（5枚＝最大{totalConfiguredCapacity}コマ）カット・補正・個別検品
            </h1>
          </div>
          <p className="text-xs text-[#52525B]">
            読み込み済み {loadedCount}/5 シート（未生成 {totalAssignedReady} コマへ自動割当 ・ 外周枠線除去 &amp; 線画強調有効）
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={multiSheetInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            className="hidden"
            onChange={(e) => handleUploadLocalSheets(e.target.files)}
          />

          <button
            type="button"
            onClick={loadSheetsAndMapping}
            disabled={isLoading || isProcessing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#18181B] bg-[#F6F6F4] hover:bg-[#ECECE8] border border-[#DCDCD6] rounded-md transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            再読み込み
          </button>

          <button
            type="button"
            onClick={() => multiSheetInputRef.current?.click()}
            disabled={isProcessing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#18181B] bg-white hover:bg-[#F6F6F4] border border-[#DCDCD6] rounded-md transition-colors cursor-pointer"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            シート画像読込
          </button>

          <button
            type="button"
            onClick={handleCutScaleAndStoreAll}
            disabled={loadedCount === 0 || isProcessing}
            className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[#18181B] hover:bg-[#27272A] disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5" />
            {isProcessing
              ? 'カット・補正・格納中...'
              : `カットしてフォルダ格納 (${totalAssignedReady}枚)`}
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="bg-white border border-[#DCDCD6] text-[#18181B] rounded-md px-4 py-2.5 text-xs font-mono-tabular">
          {statusMessage}
        </div>
      )}

      {errorMessage && (
        <div className="bg-white border border-[#DC2626] text-[#DC2626] rounded-md px-4 py-3 text-xs">
          {errorMessage}
        </div>
      )}

      {/* 5 Sheets List */}
      <div className="space-y-5">
        {sheets.map((slot) => {
          const { cols, count: cellCount } = getGridDimensions(slot.gridSize);
          const sheetAssignments: Array<GridCellAssignment | undefined> = Array.from(
            { length: cellCount },
            (_, idx) =>
              mapping.cells.find(
                (c) => c.sheetIndex === slot.sheetIndex && c.cellIndex === idx + 1
              )
          );
          const firstKey = sheetAssignments.find(Boolean)?.key || '未割当';
          const lastKey = [...sheetAssignments].reverse().find(Boolean)?.key || '';
          const ngTotal = Object.values(slot.inspections).filter(
            (x) => x.status === 'ng'
          ).length;

          return (
            <section
              key={slot.sheetIndex}
              className="bg-white border border-[#DCDCD6] rounded-lg p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono-tabular text-sm font-bold text-[#18181B]">
                    シート {slot.sheetIndex} / {MAX_SHEETS}
                  </span>

                  <div className="inline-flex items-center border border-[#DCDCD6] rounded overflow-hidden bg-[#F6F6F4]">
                    {(['3x3', '4x3', '4x4'] as SheetGridMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        disabled={isProcessing}
                        onClick={() => handleToggleSheetGridMode(slot.sheetIndex, mode)}
                        className={`px-2 py-0.5 text-[11px] font-mono-tabular font-semibold transition-colors cursor-pointer ${
                          slot.gridSize === mode
                            ? 'bg-[#18181B] text-white'
                            : 'text-[#52525B] hover:bg-[#ECECE8]'
                        }`}
                      >
                        {mode === '3x3'
                          ? '3×3 (9)'
                          : mode === '4x3'
                          ? '4×3 (12)'
                          : '4×4 (16)'}
                      </button>
                    ))}
                  </div>

                  <span className="text-xs font-mono-tabular text-[#52525B]">
                    対象: {firstKey}
                    {lastKey && lastKey !== firstKey ? ` 〜 ${lastKey}` : ''}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  {slot.previewSrc && (
                    <button
                      type="button"
                      disabled={isProcessing || slot.isInspecting}
                      onClick={() => handleInspectSheet(slot.sheetIndex)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#18181B] bg-[#F6F6F4] hover:bg-[#ECECE8] border border-[#DCDCD6] rounded transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {slot.isInspecting ? 'AI検品中...' : 'AI検品'}
                    </button>
                  )}

                  {ngTotal > 0 && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#DC2626]">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      NG {ngTotal}件
                    </span>
                  )}

                  {slot.slicedCells.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#16A34A]">
                      <Check className="w-3.5 h-3.5" />
                      {slot.slicedCells.length}コマ分割完了
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left: Clean Raw Grid Sheet Preview */}
                <div className="lg:col-span-5">
                  <div className="aspect-video w-full bg-[#F6F6F4] border border-[#DCDCD6] rounded overflow-hidden flex items-center justify-center">
                    {slot.previewSrc ? (
                      <img
                        src={slot.previewSrc}
                        alt={`シート${slot.sheetIndex}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain bg-white"
                      />
                    ) : (
                      <div className="text-center px-4 space-y-1">
                        <Grid3X3 className="w-6 h-6 text-[#A1A1AA] mx-auto" />
                        <p className="text-xs text-[#71717A]">未読み込み</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: 9, 12, or 16 Mapped Panels */}
                <div className="lg:col-span-7">
                  <div
                    className={`grid gap-2 ${
                      cols === 4 ? 'grid-cols-4' : 'grid-cols-3'
                    }`}
                  >
                    {sheetAssignments.map((cellMap, idx) => {
                      const cellIndex = idx + 1;
                      const cut = slot.slicedCells.find((c) => c.cellIndex === cellIndex);
                      const isStored = Boolean(cellMap && slot.syncedKeys.has(cellMap.key));
                      const inspect = slot.inspections[cellIndex];
                      const isNg = inspect?.status === 'ng';

                      return (
                        <div
                          key={cellIndex}
                          className={`border rounded p-1.5 space-y-1.5 ${
                            isNg
                              ? 'border-[#DC2626] bg-[#FEF2F2]'
                              : 'border-[#E4E4E0] bg-[#F6F6F4]'
                          }`}
                        >
                          {cut ? (
                            <div className="aspect-video w-full bg-white border border-[#DCDCD6] rounded overflow-hidden">
                              <img
                                src={cut.dataUrl}
                                alt={cellMap?.key || `c${cellIndex}`}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-contain"
                              />
                            </div>
                          ) : null}

                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono-tabular text-[11px] font-semibold text-[#18181B] truncate">
                              {cellMap?.key || `コマ${cellIndex}`}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {inspect?.status === 'ok' && (
                                <span className="text-[10px] font-medium text-[#16A34A]">
                                  OK
                                </span>
                              )}
                              {isStored && (
                                <span className="text-[10px] font-medium text-[#16A34A]">
                                  格納済
                                </span>
                              )}
                            </div>
                          </div>

                          {isNg && inspect?.reason && (
                            <p className="text-[10px] font-medium text-[#DC2626] leading-tight">
                              NG: {inspect.reason}
                            </p>
                          )}

                          {!cut && (
                            <p className="text-[10px] text-[#52525B] line-clamp-2 leading-snug">
                              {cellMap?.text || ''}
                            </p>
                          )}

                          {cut && (
                            <button
                              type="button"
                              onClick={() =>
                                triggerCellReplacement(slot.sheetIndex, cellIndex)
                              }
                              className="w-full inline-flex items-center justify-center gap-1 py-0.5 text-[10px] font-medium text-[#18181B] bg-white hover:bg-[#ECECE8] border border-[#DCDCD6] rounded transition-colors cursor-pointer"
                            >
                              <Upload className="w-2.5 h-2.5" />
                              差し替え
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
