export type CharacterId = 'fabre' | 'favier' | 'bull';

export interface CharacterReference {
  id: CharacterId;
  name: string;
  subtitle: string;
  defaultImage: string;
  lockPrompt: string;
  notes: string;
}

export const DEFAULT_CHARACTER_REFERENCES: CharacterReference[] = [
  {
    id: 'fabre',
    name: 'ジャン＝アンリ・ファーブル',
    subtitle: 'Jean-Henri Fabre（50代後半・博物学者）',
    defaultImage: '/assets/aistudio/ref_fabre_sheet_1796657746849_2ca0d79b.jpg',
    lockPrompt:
      'Jean-Henri Fabre (late-50s 19th-century French naturalist, full thick lush head of wavy grey-streaked hair covering the entire crown and curving naturally down to a low forehead hairline, lean weathered thoughtful face, wide-brimmed dark felt country hat outdoors, unbuttoned rural frock coat over waistcoat and cravat, leather field satchel, pocket magnifying glass)',
    notes:
      '「私」「ファーブル」「先生」が登場する場面に注入し、顔・豊かな毛量の髪型（頭頂までしっかり髪があり禿げ上がり禁止）・つば広のフェルト帽・フロックコート・肩掛け鞄・ルーペを統一します。',
  },
  {
    id: 'favier',
    name: 'ファヴィエ（庭師）',
    subtitle: 'Favier（元軍人の庭師・約60歳）',
    defaultImage: '/assets/aistudio/ref_favier_sheet_1796737516972_0ed4eeb9.jpg',
    lockPrompt:
      'Favier (wiry ~60-year-old Provençal ex-soldier gardener, thick bushy grey-white handlebar mustache, flat French cloth peasant cap / casquette, buttoned taupe-grey waistcoat over loose white linen shirt)',
    notes:
      'セリニャン時代の助手ファヴィエが登場する場面で、ハンチング帽・口髭・チョッキ姿を一貫させます。',
  },
  {
    id: 'bull',
    name: 'ブル（愛犬）',
    subtitle: 'Bull（ポインター・テリア系農家の愛犬）',
    defaultImage: '/assets/aistudio/ref_bull_sheet_1796657749669_17834ab4.jpg',
    lockPrompt:
      'Bull (Fabre’s loyal medium-sized short-haired rustic French farm dog, pointer-terrier mix, floppy ears, alert dark eyes, broad chest, relaxed tail)',
    notes:
      '「ブル」や飼い犬が登場する場面に注入し、垂れ耳・体格・毛並みのブレを防止します。',
  },
];

export const STYLE_REFERENCES = [
  {
    title: 'ch12 スタイル基準 01（p001）',
    url: '/assets/aistudio/p001_39c98c55.png',
  },
  {
    title: 'ch12 スタイル基準 02（p002）',
    url: '/assets/aistudio/p002_99cf09f2.png',
  },
  {
    title: 'ch12 スタイル基準 03（p003）',
    url: '/assets/aistudio/p003_0c3662f0.png',
  },
  {
    title: 'ch12 スタイル基準 04（p004）',
    url: '/assets/aistudio/p004_54c2875c.png',
  },
  {
    title: 'ch12 スタイル基準 05（p005）',
    url: '/assets/aistudio/p005_4d16e3a3.png',
  },
  {
    title: 'ch12 スタイル基準 06（p006）',
    url: '/assets/aistudio/p006_ad87118d.png',
  },
  {
    title: 'ch12 スタイル基準 07（p007）',
    url: '/assets/aistudio/p007_8cf57911.png',
  },
  {
    title: 'ch12 スタイル基準 08（p008）',
    url: '/assets/aistudio/p008_1c64b18a.png',
  },
  {
    title: 'ch12 スタイル基準 09（p009）',
    url: '/assets/aistudio/p009_f5af5cff.png',
  },
  {
    title: 'ch12 スタイル基準 10（p010）',
    url: '/assets/aistudio/p010_b90ce2c3.png',
  },
  {
    title: 'ch12 スタイル基準 11（p011）',
    url: '/assets/aistudio/p011_8ae4839f.png',
  },
  {
    title: 'ch12 スタイル基準 12（p012）',
    url: '/assets/aistudio/p012_de73e17b.png',
  },
  {
    title: 'ch12 スタイル基準 13（p013）',
    url: '/assets/aistudio/p013_d2dbe4bd.png',
  },
  {
    title: 'ch12 スタイル基準 14（p014）',
    url: '/assets/aistudio/p014_2f33029d.png',
  },
];

export const SAMPLE_OUTPUT_PREVIEWS = [
  {
    title: '生成サンプル 01（vol01 ch01 p012）',
    url: '/assets/aistudio/vol01_ch01_p012_1796659827195_a8cf7c55.jpg',
  },
  {
    title: '生成サンプル 02（vol01 ch01 p013）',
    url: '/assets/aistudio/vol01_ch01_p013_1796659828424_6aa2a2d2.jpg',
  },
  {
    title: '生成サンプル 03（vol01 ch01 p014）',
    url: '/assets/aistudio/vol01_ch01_p014_1796660445823_e3af9b9d.jpg',
  },
  {
    title: '生成サンプル 04（vol01 ch01 p015）',
    url: '/assets/aistudio/vol01_ch01_p015_1796660446811_14e3f88a.jpg',
  },
  {
    title: '生成サンプル 05（vol01 ch01 p016）',
    url: '/assets/aistudio/vol01_ch01_p016_1796660447206_6e823d31.jpg',
  },
  {
    title: '生成サンプル 06（vol01 ch01 p017）',
    url: '/assets/aistudio/vol01_ch01_p017_1796660487750_22faf393.jpg',
  },
  {
    title: '生成サンプル 07（vol01 ch01 p018）',
    url: '/assets/aistudio/vol01_ch01_p018_1796660489988_e0e1257b.jpg',
  },
  {
    title: '生成サンプル 08（vol01 ch01 p019）',
    url: '/assets/aistudio/vol01_ch01_p019_1796660491468_a68fad3f.jpg',
  },
  {
    title: '生成サンプル 09（vol01 ch01 p020）',
    url: '/assets/aistudio/vol01_ch01_p020_1796660897679_8c5b7058.jpg',
  },
];

export const FABRE_SKILL_MARKDOWN = `# Fabre Pencil Sketch Skill Specification

## 1. Visual Style Lock
- **Medium**: Monochrome rough graphite pencil and soft grey watercolor wash sketch.
- **Background**: Pure solid white (\`#FFFFFF\`), zero off-white paper tint, zero paper grain, zero rectangular border frames.
- **Line Work**: Loose, minimalist 19th-century naturalist field-notebook contours that trail off cleanly into pure white.

## 2. 16:9 Composition & Subtitle Margin
- **Aspect Ratio**: \`16:9\` (1920x1080 target canvas).
- **Focal Zone**: Upper-middle 60% of the frame, 1–2 symbolic focal subjects + minimal environmental props.
- **Telop Margin**: Keep the bottom 25% of the frame completely empty pure solid white (\`#FFFFFF\`) for YouTube subtitles.

## 3. Scientific Taxonomy & Anti-Grotesque Rule
- Identify real Latin binomial species names mentioned in each paragraph (e.g., *Scarabaeus sacer*, *Cerceris bupresticida*, *Cleonus ophthalmicus*) and preserve accurate external anatomical proportions.
- **Anti-Grotesque**: Maintain calm scientific field-notebook observation—no gore, no slime, no visceral dissection, no horror exaggeration, no text labels or frame borders.

## 4. Canonical Character Locks
- **Jean-Henri Fabre**: ${DEFAULT_CHARACTER_REFERENCES[0].lockPrompt}
- **Favier**: ${DEFAULT_CHARACTER_REFERENCES[1].lockPrompt}
- **Bull**: ${DEFAULT_CHARACTER_REFERENCES[2].lockPrompt}
`;
