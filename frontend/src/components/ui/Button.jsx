import { forwardRef } from "react";
import { motion } from "framer-motion";
import { Loader2 } from "lucide-react";

const VARIANTS = {
  primary:
    "bg-navy-900 text-white hover:bg-navy-800 active:bg-navy-950 shadow-sm border border-transparent hover:shadow-[var(--shadow-glow-navy)]",
  accent:
    "bg-teal-600 text-white hover:bg-teal-700 active:bg-teal-700 shadow-sm border border-transparent hover:shadow-[var(--shadow-glow-teal)]",
  secondary:
    "bg-surface text-ink border border-border-subtle hover:bg-surface-muted hover:border-teal-300 shadow-xs",
  ghost:
    "bg-transparent text-ink-muted hover:bg-navy-50 hover:text-navy-900 border border-transparent",
  danger:
    "bg-rose-600 text-white hover:bg-rose-700 active:bg-rose-800 shadow-sm border border-transparent hover:shadow-[var(--shadow-glow-danger)]",
  softDanger:
    "bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100",
};

const SIZES = {
  sm: "h-8 px-3 text-xs gap-1.5 rounded-[var(--radius-control)]",
  md: "h-10 px-4 text-sm gap-2 rounded-[var(--radius-control)]",
  lg: "h-11 px-5 text-sm gap-2 rounded-[var(--radius-control)]",
};

/**
 * Reusable accessible button with subtle 3D press and theme-matched hover glow.
 * Never delays or blocks form submission callbacks.
 */
export const Button = forwardRef(function Button(
  {
    variant = "primary",
    size = "md",
    loading = false,
    disabled = false,
    leftIcon = null,
    rightIcon = null,
    className = "",
    children,
    type = "button",
    ...rest
  },
  ref
) {
  const isDisabled = disabled || loading;
  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={isDisabled}
      whileHover={isDisabled ? undefined : { y: -1.5, scale: 1.01 }}
      whileTap={isDisabled ? undefined : { scale: 0.97, y: 0 }}
      transition={{ duration: 0.15, ease: "easeOut" }}
      className={`inline-flex shrink-0 items-center justify-center font-semibold transition-all duration-200 cursor-pointer disabled:cursor-not-allowed disabled:opacity-55 ${
        VARIANTS[variant] || VARIANTS.primary
      } ${SIZES[size] || SIZES.md} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : leftIcon}
      <span>{children}</span>
      {!loading ? rightIcon : null}
    </motion.button>
  );
});
