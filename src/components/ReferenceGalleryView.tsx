import React, { useRef } from 'react';
import { Upload, RotateCcw } from 'lucide-react';
import {
  CharacterId,
  CharacterReference,
  SAMPLE_OUTPUT_PREVIEWS,
  STYLE_REFERENCES,
} from '../data/fabreSkillMd';

interface ReferenceGalleryViewProps {
  characters: CharacterReference[];
  customCharImages: Record<string, string>;
  onUpdateCharacterLock: (id: CharacterId, lockPrompt: string) => void;
  onUploadCharacterImage: (id: CharacterId, dataUrl: string) => void;
  onResetCharacter: (id: string) => void;
}

export const ReferenceGalleryView: React.FC<ReferenceGalleryViewProps> = ({
  characters,
  customCharImages,
  onUpdateCharacterLock,
  onUploadCharacterImage,
  onResetCharacter,
}) => {
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const handleFileChange = (id: CharacterId, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUploadCharacterImage(id, reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-8 space-y-12">
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#DCDCD6] pb-4">
          <div>
            <h2 className="text-xl font-semibold text-[#18181B]">固定キャラクター設定</h2>
            <p className="text-sm text-[#52525B] mt-1">
              ファーブル・庭師ファヴィエ・飼い犬ブルが登場する段落では、以下の容姿・服装指定が一貫して参照・注入されます。
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {characters.map((char) => {
            const imgSrc = customCharImages[char.id] || char.defaultImage;
            return (
              <div
                key={char.id}
                className="bg-white border border-[#DCDCD6] rounded-lg p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="text-base font-semibold text-[#18181B]">{char.name}</h3>
                    <p className="text-xs text-[#71717A] mt-0.5">{char.subtitle}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      ref={(el) => {
                        fileInputRefs.current[char.id] = el;
                      }}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleFileChange(char.id, e)}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRefs.current[char.id]?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#18181B] bg-[#F6F6F4] hover:bg-[#ECECE8] border border-[#DCDCD6] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      参照画像を変更
                    </button>
                    {customCharImages[char.id] && (
                      <button
                        type="button"
                        onClick={() => onResetCharacter(char.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#52525B] hover:text-[#18181B] border border-[#DCDCD6] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        初期画像に戻す
                      </button>
                    )}
                  </div>
                </div>

                <div className="aspect-video w-full bg-[#F6F6F4] border border-[#E4E4E0] rounded overflow-hidden">
                  <img
                    src={imgSrc}
                    alt={char.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain bg-white"
                  />
                </div>

                <p className="text-xs text-[#52525B] leading-relaxed">{char.notes}</p>

                <div className="space-y-1.5">
                  <label
                    htmlFor={`lock-${char.id}`}
                    className="block text-[11px] font-medium text-[#71717A]"
                  >
                    キャラクター固定プロンプト（英語）
                  </label>
                  <textarea
                    id={`lock-${char.id}`}
                    rows={4}
                    value={char.lockPrompt}
                    onChange={(e) => onUpdateCharacterLock(char.id, e.target.value)}
                    className="w-full rounded-md border border-[#DCDCD6] bg-[#F6F6F4] px-3 py-2 text-xs font-mono-tabular text-[#18181B] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="space-y-4">
        <div className="border-b border-[#DCDCD6] pb-3">
          <h2 className="text-lg font-semibold text-[#18181B]">ch12 鉛筆画スタイル参照シート</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {STYLE_REFERENCES.map((item) => (
            <div
              key={item.url}
              className="bg-white border border-[#DCDCD6] rounded-lg p-3 space-y-2"
            >
              <div className="aspect-video bg-[#FFFFFF] border border-[#E4E4E0] rounded overflow-hidden">
                <img
                  src={item.url}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>
              <p className="text-xs text-[#52525B] truncate">{item.title}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <div className="border-b border-[#DCDCD6] pb-3">
          <h2 className="text-lg font-semibold text-[#18181B]">生成サンプルプレビュー</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {SAMPLE_OUTPUT_PREVIEWS.map((item) => (
            <div
              key={item.url}
              className="bg-white border border-[#DCDCD6] rounded-lg p-3 space-y-2"
            >
              <div className="aspect-video bg-[#FFFFFF] border border-[#E4E4E0] rounded overflow-hidden">
                <img
                  src={item.url}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>
              <p className="text-xs text-[#52525B] truncate">{item.title}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
