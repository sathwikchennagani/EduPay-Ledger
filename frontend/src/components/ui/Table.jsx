export function TableContainer({ className = "", children }) {
  return (
    <div
      className={`overflow-x-auto rounded-[var(--radius-card)] border border-border-subtle bg-surface shadow-[var(--shadow-card)] ${className}`}
    >
      {children}
    </div>
  );
}

export function Table({ className = "", children }) {
  return <table className={`min-w-full divide-y divide-border-subtle text-sm ${className}`}>{children}</table>;
}

export function TableHead({ sticky = true, className = "", children }) {
  return (
    <thead
      className={`bg-surface-muted text-left text-[11px] font-semibold uppercase tracking-wider text-ink-subtle ${
        sticky ? "sticky top-0 z-10 shadow-[0_1px_0_rgba(226,232,240,1)]" : ""
      } ${className}`}
    >
      {children}
    </thead>
  );
}

export function TableBody({ className = "", children }) {
  return <tbody className={`divide-y divide-slate-100 bg-surface ${className}`}>{children}</tbody>;
}

export function TableRow({ className = "", children, ...rest }) {
  return (
    <tr className={`transition-colors hover:bg-navy-50/55 ${className}`} {...rest}>
      {children}
    </tr>
  );
}

export function TableHeaderCell({ align = "left", className = "", children }) {
  const alignCls = align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left";
  return <th className={`whitespace-nowrap px-4 py-3 ${alignCls} ${className}`}>{children}</th>;
}

export function TableCell({ align = "left", className = "", children, ...rest }) {
  const alignCls = align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left";
  return (
    <td className={`px-4 py-3 text-ink ${alignCls} ${className}`} {...rest}>
      {children}
    </td>
  );
}

export function TableSkeletonRows({ rows = 5, columns = 5 }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <tr key={rowIdx} aria-hidden="true">
          {Array.from({ length: columns }).map((__, colIdx) => (
            <td key={colIdx} className="px-4 py-3.5">
              <div
                className="skeleton-shimmer h-3.5 rounded-full"
                style={{ width: colIdx === 0 ? "72%" : colIdx === columns - 1 ? "48%" : "62%" }}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
