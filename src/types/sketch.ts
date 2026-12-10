export interface SpeciesNote {
  japaneseName: string;
  scientificName: string;
  morphologyNotes: string;
}

export interface SketchWash {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rotation?: number;
  opacity?: number;
}

export interface SketchStroke {
  d: string;
  width?: number;
  opacity?: number;
  style?: string;
}

export interface SceneLayers {
  washes?: SketchWash[];
  strokes?: SketchStroke[];
}

export interface ParagraphItem {
  key: string;
  id: string;
  paragraphCode: string;
  volume: string;
  chapter: string;
  sourceFile: string;
  chapterTitle: string;
  text: string;
  status?: 'idle' | 'generating' | 'done' | 'error';
  imageUrl?: string;
  pngDataUrl?: string;
  svgString?: string;
  symbolicConcept?: string;
  detectedCharacters?: string[];
  species?: SpeciesNote[];
  antiGrotesqueNotes?: string;
  masterPrompt?: string;
  sceneLayers?: SceneLayers;
  errorMessage?: string;
}

export interface StoredFolderSummary {
  folderKey: string;
  volume: string;
  chapter: string;
  chapterTitle: string;
  total: number;
  done: number;
  missing: number;
  updatedAt?: string;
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
