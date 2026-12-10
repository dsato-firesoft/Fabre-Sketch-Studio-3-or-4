import React, { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { FABRE_SKILL_MARKDOWN } from '../data/fabreSkillMd';

export const SkillDocView: React.FC = () => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(FABRE_SKILL_MARKDOWN);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const blob = new Blob([FABRE_SKILL_MARKDOWN], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fabre-pencil-sketch-skill.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-[960px] mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#DCDCD6] pb-4">
        <div>
          <h2 className="text-xl font-semibold text-[#18181B]">
            再現スキル定義書（fabre-pencil-sketch-skill.md）
          </h2>
          <p className="text-sm text-[#52525B] mt-1">
            ローカル環境の{' '}
            <span className="font-mono-tabular text-xs text-[#18181B]">
              C:\assets\youtube\ファーブル昆虫記\data\
            </span>{' '}
            直下に保存して再利用できる精密仕様書です。
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#18181B] bg-white hover:bg-[#ECECE8] border border-[#DCDCD6] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'コピーしました' : 'MDをコピー'}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            スキルMDをダウンロード
          </button>
        </div>
      </div>

      <div className="bg-white border border-[#DCDCD6] rounded-lg p-6">
        <pre className="text-xs sm:text-[13px] leading-relaxed font-mono-tabular text-[#18181B] whitespace-pre-wrap break-words">
          {FABRE_SKILL_MARKDOWN}
        </pre>
      </div>
    </div>
  );
};
