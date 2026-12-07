'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

interface Option {
  value: string;
  label: string;
}
interface OrderFilterProps {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  align?: 'left' | 'right';
}

export default function OrderFilter({
  label,
  value,
  options,
  onChange,
  align = 'left',
}: OrderFilterProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const groupId = useId();

  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative min-w-0">
      <button
        ref={trigger}
        type="button"
        aria-label={`${label}: ${options.find((option) => option.value === value)?.label ?? value}`}
        aria-expanded={open}
        aria-controls={`${groupId}-options`}
        onClick={() => setOpen((previous) => !previous)}
        className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border bg-white px-3 text-left text-sm font-medium text-[#1A0A5E] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1A0A5E] ${open ? 'border-[#1A0A5E]' : 'border-slate-300 hover:border-[#1A0A5E]/60'}`}
      >
        <span className="truncate">
          {options.find((option) => option.value === value)?.label ?? value}
        </span>
        <ChevronDown
          size={16}
          className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div
          id={`${groupId}-options`}
          className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} top-full z-20 mt-2 w-max min-w-full max-w-[min(19rem,calc(100vw-3rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-[#1A0A5E]/15`}
        >
          <fieldset>
            <legend className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {label}
            </legend>
            {options.map((option) => (
              <label
                key={option.value}
                className={`flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-slate-50 ${value === option.value ? 'bg-[#1A0A5E]/5 font-semibold text-[#1A0A5E]' : 'text-slate-700'}`}
              >
                <input
                  type="radio"
                  name={groupId}
                  value={option.value}
                  checked={value === option.value}
                  onChange={() => {
                    onChange(option.value);
                    setOpen(false);
                    trigger.current?.focus();
                  }}
                  className="h-4 w-4 shrink-0 accent-[#1A0A5E]"
                />
                <span className="flex-1">{option.label}</span>
                {value === option.value && <Check size={15} aria-hidden="true" />}
              </label>
            ))}
          </fieldset>
        </div>
      )}
    </div>
  );
}
