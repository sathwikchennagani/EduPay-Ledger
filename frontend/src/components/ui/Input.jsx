import { forwardRef, useId } from "react";

export function FieldLabel({ htmlFor, required = false, className = "", children }) {
  return (
    <label
      htmlFor={htmlFor}
      className={`block text-xs font-semibold uppercase tracking-wide text-ink-muted ${className}`}
    >
      {children}
      {required ? <span className="ml-0.5 text-rose-600">*</span> : null}
    </label>
  );
}

const baseFieldClass =
  "block w-full rounded-[var(--radius-control)] border bg-surface text-sm text-ink shadow-xs transition-colors placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500";

export const Input = forwardRef(function Input(
  {
    id,
    label,
    hint,
    error,
    leftIcon = null,
    rightSlot = null,
    required = false,
    className = "",
    containerClassName = "",
    ...rest
  },
  ref
) {
  const autoId = useId();
  const inputId = id || autoId;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;

  return (
    <div className={containerClassName}>
      {label ? (
        <FieldLabel htmlFor={inputId} required={required} className="mb-1.5">
          {label}
        </FieldLabel>
      ) : null}
      <div className="relative flex items-center">
        {leftIcon ? (
          <span className="pointer-events-none absolute left-3 text-slate-400" aria-hidden="true">
            {leftIcon}
          </span>
        ) : null}
        <input
          ref={ref}
          id={inputId}
          required={required}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : hint ? hintId : undefined}
          className={`${baseFieldClass} h-10 px-3 ${leftIcon ? "pl-9" : ""} ${
            rightSlot ? "pr-10" : ""
          } ${
            error
              ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/20"
              : "border-slate-300 hover:border-slate-400"
          } ${className}`}
          {...rest}
        />
        {rightSlot ? <span className="absolute right-2.5 flex items-center">{rightSlot}</span> : null}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="mt-1.5 text-xs font-medium text-rose-600">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="mt-1.5 text-xs text-ink-subtle">
          {hint}
        </p>
      ) : null}
    </div>
  );
});

export const Select = forwardRef(function Select(
  {
    id,
    label,
    hint,
    error,
    required = false,
    className = "",
    containerClassName = "",
    children,
    ...rest
  },
  ref
) {
  const autoId = useId();
  const selectId = id || autoId;

  return (
    <div className={containerClassName}>
      {label ? (
        <FieldLabel htmlFor={selectId} required={required} className="mb-1.5">
          {label}
        </FieldLabel>
      ) : null}
      <select
        ref={ref}
        id={selectId}
        required={required}
        aria-invalid={Boolean(error)}
        className={`${baseFieldClass} h-10 px-3 ${
          error
            ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/20"
            : "border-slate-300 hover:border-slate-400"
        } ${className}`}
        {...rest}
      >
        {children}
      </select>
      {error ? (
        <p role="alert" className="mt-1.5 text-xs font-medium text-rose-600">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-ink-subtle">{hint}</p>
      ) : null}
    </div>
  );
});

export const Textarea = forwardRef(function Textarea(
  {
    id,
    label,
    hint,
    error,
    required = false,
    rows = 3,
    className = "",
    containerClassName = "",
    ...rest
  },
  ref
) {
  const autoId = useId();
  const areaId = id || autoId;

  return (
    <div className={containerClassName}>
      {label ? (
        <FieldLabel htmlFor={areaId} required={required} className="mb-1.5">
          {label}
        </FieldLabel>
      ) : null}
      <textarea
        ref={ref}
        id={areaId}
        rows={rows}
        required={required}
        aria-invalid={Boolean(error)}
        className={`${baseFieldClass} px-3 py-2 ${
          error
            ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/20"
            : "border-slate-300 hover:border-slate-400"
        } ${className}`}
        {...rest}
      />
      {error ? (
        <p role="alert" className="mt-1.5 text-xs font-medium text-rose-600">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-ink-subtle">{hint}</p>
      ) : null}
    </div>
  );
});
