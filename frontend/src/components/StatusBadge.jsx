import { Badge } from "./ui/Badge";

const TONE_MAP = {
  COMMITTED: "success",
  REJECTED: "danger",
  RECEIVED: "warning",
  VALIDATED: "info",
  PROCESSING: "indigo",
  REPLAY: "navy",
  PAYLOAD_CONFLICT: "danger",
  OPEN: "warning",
  REVIEWED: "success",
  DISMISSED: "neutral",
  HIGH: "danger",
  CRITICAL: "critical",
  MEDIUM: "warning",
  LOW: "neutral",
  ADMIN: "navy",
  USER: "teal",
  ACTIVE: "success",
  INACTIVE: "neutral",
};

const DISPLAY_LABELS = {
  USER: "Student",
  ADMIN: "Admin",
};

export function StatusBadge({ value, dot = false }) {
  const key = String(value || "").toUpperCase();
  const tone = TONE_MAP[key] || "neutral";
  const label = DISPLAY_LABELS[key] || key || "—";
  return (
    <Badge tone={tone} dot={dot}>
      {label}
    </Badge>
  );
}
