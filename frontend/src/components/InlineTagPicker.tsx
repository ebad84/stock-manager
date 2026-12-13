import { useState } from 'react';
import { Check, Tag as TagIcon, X } from 'lucide-react';
import { toPersianDigits } from '../lib/jalali';
import type { Tag } from '../lib/types';

interface InlineTagPickerProps {
  tags: Tag[];
  selectedIds: number[];
  onChange: (nextIds: number[]) => void;
  disabled?: boolean;
  compact?: boolean;
  label?: string;
}

export function InlineTagPicker({
  tags,
  selectedIds,
  onChange,
  disabled = false,
  compact = false,
  label = 'انتخاب تگ‌های قطعه',
}: InlineTagPickerProps) {
  const [open, setOpen] = useState(false);

  const selectedSet = new Set(selectedIds);
  const selectedTags = tags.filter((t) => selectedSet.has(t.id));

  const toggleTag = (tagId: number) => {
    if (disabled) return;
    if (selectedSet.has(tagId)) {
      onChange(selectedIds.filter((id) => id !== tagId));
    } else {
      onChange([...selectedIds, tagId]);
    }
  };

  if (tags.length === 0) return null;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1">
        {selectedTags.map((tag) => (
          <span
            key={tag.id}
            className="inline-flex items-center gap-1 rounded-md border border-[#c8b89a] dark:border-[#4d3729] bg-[#f4ede0] dark:bg-[#2a1f17] px-1.5 py-0.5 text-[11px] font-medium text-slate-800 dark:text-slate-100"
          >
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: tag.color }}
              aria-hidden="true"
            />
            <span className="max-w-[110px] truncate">{tag.name}</span>
            {!disabled && (
              <button
                type="button"
                onClick={() => toggleTag(tag.id)}
                aria-label={`حذف تگ ${tag.name}`}
                className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
              >
                <X size={11} />
              </button>
            )}
          </span>
        ))}

        <button
          type="button"
          disabled={disabled}
          aria-label={label}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className={`inline-flex items-center gap-1 rounded-md border transition-colors disabled:opacity-50 ${
            open
              ? 'border-[#8b5e3c] bg-[#ede5d4] dark:bg-[#3a2b20] text-[#5c3d28] dark:text-[#f0cda5]'
              : 'border-dashed border-[#c8b89a] dark:border-[#4d3729] bg-transparent text-slate-600 dark:text-slate-300 hover:bg-[#ede5d4]/70 dark:hover:bg-[#2e2219]'
          } ${compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-1 text-xs'}`}
        >
          <TagIcon size={compact ? 11 : 12} />
          <span>
            {selectedTags.length > 0
              ? `ویرایش تگ (${toPersianDigits(selectedTags.length)})`
              : 'انتخاب تگ'}
          </span>
        </button>
      </div>

      {open && (
        <div className="rounded-lg border border-[#c8b89a] dark:border-[#4d3729] bg-[#faf7f2] dark:bg-[#1e150f] p-2 space-y-1.5">
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tag) => {
              const active = selectedSet.has(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => toggleTag(tag.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-[#8b5e3c] dark:border-[#d9a773] bg-[#ede5d4] dark:bg-[#3a2b20] text-slate-900 dark:text-white'
                      : 'border-[#d8ccb8] dark:border-[#3e2c20] bg-[#faf7f2] dark:bg-[#241a13] text-slate-600 dark:text-slate-300 hover:bg-[#f1e8d8] dark:hover:bg-[#2e2219]'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: tag.color }}
                    aria-hidden="true"
                  />
                  <span>{tag.name}</span>
                  {active && <Check size={11} className="text-[#8b5e3c] dark:text-[#d9a773]" />}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between pt-1 border-t border-[#e4dac8] dark:border-[#38281e]">
            {selectedTags.length > 0 ? (
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-[11px] text-rose-700 dark:text-rose-400 hover:underline"
              >
                پاک‌کردن همه
              </button>
            ) : (
              <span className="text-[11px] text-slate-400">روی تگ‌ها کلیک کنید</span>
            )}
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[11px] font-medium text-[#7a5436] dark:text-[#d9a773] hover:underline"
            >
              بستن
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
