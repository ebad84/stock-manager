import { useState } from 'react';
import { Cpu } from 'lucide-react';

interface PartImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function PartImage({ src, alt, className = '', size = 'md' }: PartImageProps) {
  const [failed, setFailed] = useState(false);

  const iconSize = size === 'sm' ? 18 : size === 'lg' ? 40 : 24;

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-800/80 text-slate-400 dark:text-slate-500 select-none ${className}`}
      >
        <Cpu size={iconSize} strokeWidth={1.5} />
        {size === 'lg' && (
          <span className="mt-2 text-xs text-slate-500 dark:text-slate-400">بدون تصویر</span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-slate-100 dark:bg-slate-800 ${className}`}
    />
  );
}
