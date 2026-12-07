import type { GuideStatus } from "@4lothru/guide-schema";
import { healthClassName, healthDetail, healthLabel, type GuideHealth } from "../health";

export function GuideHealthBadge({ health }: { health?: GuideHealth }) {
  return (
    <span className={`health-badge ${healthClassName(health)}`} title={healthDetail(health)}>
      {healthLabel(health)}
    </span>
  );
}

export function GuideStatusBadge({ status }: { status?: GuideStatus }) {
  if (!status || status === "active") return null;
  return <span className={`status-badge status-${status}`}>{status}</span>;
}
