import { useEffect, useId, useState, type ReactNode } from 'react';
import { parseNaira } from '../lib/format';
import { IconAlert } from './Icons';

export function FieldError({ id, children }: { id: string; children?: ReactNode }) {
  if (!children) return null;
  return (
    <p id={id} className="error" role="alert" style={{ margin: 0 }}>
      <IconAlert size={16} />
      <span>{children}</span>
    </p>
  );
}

/** Naira amount input: accepts "1,200,000", "1.2m", "250k"; shows grouped digits on blur. */
export function NairaField({
  label,
  value,
  onChange,
  error,
  hint,
}: {
  label: string;
  value: number | null;
  onChange: (n: number | null) => void;
  error?: string;
  hint?: string;
}) {
  const id = useId();
  const [text, setText] = useState(value === null ? '' : value.toLocaleString('en-US'));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(value === null ? '' : value.toLocaleString('en-US'));
  }, [value, focused]);
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <div className="input-affix">
        <span aria-hidden="true">₦</span>
        <input
          id={id}
          className="input num"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint ${id}-err`}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            setText(e.target.value);
            onChange(parseNaira(e.target.value));
          }}
        />
      </div>
      {hint && (
        <span id={`${id}-hint`} className="hint">
          {hint}
        </span>
      )}
      <FieldError id={`${id}-err`}>{error}</FieldError>
    </div>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  suffix,
  min,
  max,
  step = 1,
  error,
  hint,
}: {
  label: string;
  value: number | null;
  onChange: (n: number | null) => void;
  suffix?: string;
  min?: number;
  max?: number;
  step?: number;
  error?: string;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
        {suffix ? <span className="faint"> ({suffix})</span> : null}
      </label>
      <input
        id={id}
        className="input num"
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={value === null || Number.isNaN(value) ? '' : value}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint ${id}-err`}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
      {hint && (
        <span id={`${id}-hint`} className="hint">
          {hint}
        </span>
      )}
      <FieldError id={`${id}-err`}>{error}</FieldError>
    </div>
  );
}

export function DateField({
  label,
  value,
  onChange,
  min,
  error,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  min?: string;
  error?: string;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input num"
        type="date"
        min={min}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint ${id}-err`}
        onChange={(e) => onChange(e.target.value)}
        style={{ colorScheme: 'dark' }}
      />
      {hint && (
        <span id={`${id}-hint`} className="hint">
          {hint}
        </span>
      )}
      <FieldError id={`${id}-err`}>{error}</FieldError>
    </div>
  );
}

/** Segmented control (toggle buttons with aria-pressed), keyboard accessible as a button group. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ value: T; label: string; disabled?: boolean }>;
  value: T;
  onChange: (v: T) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      <span className="label" id={id}>
        {label}
      </span>
      <div className="seg" role="group" aria-labelledby={id}>
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={o.value === value} disabled={o.disabled} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Switch({ label, checked, onChange, describedBy }: { label: string; checked: boolean; onChange: (v: boolean) => void; describedBy?: string }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" checked={checked} aria-describedby={describedBy} onChange={(e) => onChange(e.target.checked)} />
      <span className="small">{label}</span>
    </label>
  );
}
