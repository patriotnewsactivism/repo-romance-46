import { useEffect, useState } from 'react';
import { apiBaseUrl } from '@/lib/api-base-url';

type HealthPayload = {
  status?: string;
  commit?: string | null;
  version?: string;
};

export function BuildBadge({ className }: { className?: string }) {
  const [label, setLabel] = useState<string>('build unknown');

  useEffect(() => {
    const base = apiBaseUrl ?? '';
    const controller = new AbortController();
    void fetch(`${base}/api/healthz`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const body = (await response.json()) as HealthPayload;
        const commit = typeof body.commit === 'string' && body.commit.trim() ? body.commit.trim().slice(0, 7) : null;
        setLabel(commit ? `build ${commit}` : 'build unknown');
      })
      .catch(() => {
        setLabel('build unknown');
      });
    return () => controller.abort();
  }, []);

  return (
    <span className={`whitespace-nowrap ${className ?? ""}`.trim()} data-testid="build-badge" title="Deployed API commit">
      {label}
    </span>
  );
}
