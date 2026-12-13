import { useLayoutEffect, useRef } from 'react';
import { formatPriceInput, parsePriceInput, toEnglishDigits } from '../lib/jalali';

interface PriceInputProps {
  id?: string;
  value: string;
  onChange: (rawDigits: string) => void;
  placeholder?: string;
  className?: string;
  'aria-label'?: string;
  disabled?: boolean;
  required?: boolean;
}

export function PriceInput({
  id,
  value,
  onChange,
  placeholder,
  className,
  'aria-label': ariaLabel,
  disabled,
  required,
}: PriceInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingDigitsBeforeCursor = useRef<number | null>(null);

  const formatted = formatPriceInput(value);

  useLayoutEffect(() => {
    const targetDigits = pendingDigitsBeforeCursor.current;
    const el = inputRef.current;
    if (targetDigits === null || !el || document.activeElement !== el) return;
    pendingDigitsBeforeCursor.current = null;

    let pos = 0;
    let seen = 0;
    while (pos < formatted.length && seen < targetDigits) {
      if (/\d/.test(formatted[pos])) seen += 1;
      pos += 1;
    }
    el.setSelectionRange(pos, pos);
  }, [formatted]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value;
    const sel = e.target.selectionStart ?? rawVal.length;
    const prefix = toEnglishDigits(rawVal.slice(0, sel));
    pendingDigitsBeforeCursor.current = (prefix.match(/\d/g) ?? []).length;
    onChange(parsePriceInput(rawVal));
  };

  return (
    <input
      ref={inputRef}
      id={id}
      type="text"
      inputMode="numeric"
      dir="ltr"
      aria-label={ariaLabel}
      value={formatted}
      onChange={handleChange}
      placeholder={placeholder}
      disabled={disabled}
      required={required}
      className={className}
    />
  );
}
