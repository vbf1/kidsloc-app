'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';

type AppSelectProps = {
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (event: { target: { value: string } }) => void;
  children?: React.ReactNode;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  id?: string;
  className?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  title?: string;
};

type Option = { value: string; label: string; disabled: boolean };

function textOf(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children);
  return '';
}

function collectOptions(children: React.ReactNode): Option[] {
  return React.Children.toArray(children).flatMap((child) => {
    if (!React.isValidElement<{ value?: string | number; children?: React.ReactNode; disabled?: boolean }>(child)) return [];
    if (child.type === React.Fragment) return collectOptions(child.props.children);
    if (child.type !== 'option') return [];
    return [{
      value: String(child.props.value ?? textOf(child.props.children)),
      label: textOf(child.props.children),
      disabled: Boolean(child.props.disabled),
    }];
  });
}

export function AppSelect({
  value,
  defaultValue,
  onChange,
  children,
  disabled = false,
  required = false,
  name,
  id,
  className = '',
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  title,
}: AppSelectProps) {
  const options = useMemo(() => collectOptions(children), [children]);
  const [internalValue, setInternalValue] = useState(String(defaultValue ?? options[0]?.value ?? ''));
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const currentValue = value === undefined ? internalValue : String(value);
  const selected = options.find((option) => option.value === currentValue);
  const placeholder = options.find((option) => option.value === '' )?.label || 'Selecione uma opção';
  const label = ariaLabel || title || ariaLabelledBy || selected?.label || 'Selecionar opção';

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeEscape);
    };
  }, [open]);

  function choose(option: Option) {
    if (option.disabled) return;
    if (value === undefined) setInternalValue(option.value);
    onChange?.({ target: { value: option.value } });
    setOpen(false);
  }

  return (
    <div ref={rootRef} className="relative min-w-0">
      {name && <input type="hidden" name={name} value={currentValue} />}
      <button
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-required={required || undefined}
        disabled={disabled}
        title={title}
        onClick={() => setOpen((current) => !current)}
        className={`flex min-h-11 w-full min-w-0 items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-3 text-left text-sm font-normal text-slate-800 shadow-sm outline-none transition hover:border-purple-300 focus:border-[#8054d8] focus:ring-4 focus:ring-purple-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 ${className}`}
      >
        <span className={`min-w-0 flex-1 truncate ${selected ? '' : 'text-slate-400'}`}>{selected?.label || placeholder}</span>
        <svg aria-hidden="true" viewBox="0 0 20 20" className={`size-5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} fill="none">
          <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div role="listbox" aria-label={String(label)} className="absolute left-0 right-0 top-[calc(100%+6px)] z-[120] max-h-64 min-w-0 overflow-y-auto rounded-2xl border border-purple-100 bg-white p-2 shadow-[0_16px_45px_rgba(39,24,70,0.18)]">
          {options.map((option) => {
            const active = option.value === currentValue;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={active}
                disabled={option.disabled}
                onClick={() => choose(option)}
                className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-40 ${active ? 'bg-purple-50 font-semibold text-[#6840bd]' : 'text-slate-700 hover:bg-slate-50'}`}
              >
                <span className="min-w-0 break-words">{option.label}</span>
                {active && <span aria-hidden="true" className="shrink-0 font-bold text-[#6840bd]">✓</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
