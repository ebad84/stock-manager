import { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  formatJalaliParts,
  getTehranComponents,
  gregorianToJalali,
  JALALI_MONTHS,
  JALALI_WEEKDAYS_SHORT,
  jalaliMonthFirstWeekday,
  jalaliMonthLength,
  jalaliTodayStr,
  parseJalaliDate,
  toPersianDigits,
} from '../lib/jalali';

interface JalaliDateInputProps {
  id?: string;
  label?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
}

export function JalaliDateInput({
  id,
  label,
  value,
  onChange,
  placeholder = '۱۴۰۵/۰۵/۰۳',
  className = '',
}: JalaliDateInputProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const nowTehran = getTehranComponents(new Date());
  const todayJ = gregorianToJalali(nowTehran.year, nowTehran.month, nowTehran.day);
  const parsed = parseJalaliDate(value);

  const [viewYear, setViewYear] = useState(parsed?.jy ?? todayJ.jy);
  const [viewMonth, setViewMonth] = useState(parsed?.jm ?? todayJ.jm);

  useEffect(() => {
    if (!open) return;
    const p = parseJalaliDate(value);
    if (p) {
      setViewYear(p.jy);
      setViewMonth(p.jm);
    }
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open, value]);

  const daysInMonth = jalaliMonthLength(viewYear, viewMonth);
  const firstDow = jalaliMonthFirstWeekday(viewYear, viewMonth);

  const stepMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    setViewMonth(m);
    setViewYear(y);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {label && (
        <label
          htmlFor={id}
          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
        >
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 px-3 pl-10 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 tabular-nums"
        />
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label={label ? `انتخاب تاریخ ${label}` : 'باز کردن تقویم جلالی'}
          className="absolute left-1.5 p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <Calendar size={16} />
        </button>
      </div>

      {open && (
        <div className="absolute z-50 mt-1.5 left-0 w-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-sepia-card dark:bg-slate-900 p-3 shadow-lg">
          <div className="flex items-center justify-between mb-3">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              aria-label="ماه قبل"
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              <ChevronRight size={16} />
            </button>
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {JALALI_MONTHS[viewMonth - 1]} {toPersianDigits(viewYear)}
            </span>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              aria-label="ماه بعد"
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              <ChevronLeft size={16} />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            {JALALI_WEEKDAYS_SHORT.map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {Array.from({ length: firstDow }).map((_, idx) => (
              <span key={`pad-${idx}`} />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
              const isSelected =
                parsed && parsed.jy === viewYear && parsed.jm === viewMonth && parsed.jd === day;
              const isToday =
                todayJ.jy === viewYear && todayJ.jm === viewMonth && todayJ.jd === day;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => {
                    onChange(formatJalaliParts(viewYear, viewMonth, day));
                    setOpen(false);
                  }}
                  className={`h-8 w-8 mx-auto rounded-lg text-xs tabular-nums transition-colors ${
                    isSelected
                      ? 'bg-blue-700 text-white font-semibold'
                      : isToday
                        ? 'border border-blue-600 text-blue-700 dark:text-blue-400 font-semibold hover:bg-blue-50 dark:hover:bg-blue-950/40'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {toPersianDigits(day)}
                </button>
              );
            })}
          </div>

          <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                onChange(jalaliTodayStr());
                setOpen(false);
              }}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
            >
              انتخاب امروز ({jalaliTodayStr()})
            </button>
            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                پاک کردن
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
