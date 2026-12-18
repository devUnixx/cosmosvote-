import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getTokenContract } from '../utils/tokenContract';

export interface TokenHolder {
  address: string;
  balance: number;
}

export interface TokenDistribution {
  totalSupply: number;
  holders: TokenHolder[];
}

export interface DistributionMetrics {
  totalSupply: number;
  holderCount: number;
  top10Concentration: number;
  giniCoefficient: number;
}

/**
 * Computes the Gini coefficient for a list of non-negative balances.
 * Returns a value between 0 (perfect equality) and 1 (perfect inequality).
 */
export function computeGini(balances: number[]): number {
  const values = balances.filter((b) => Number.isFinite(b) && b >= 0).sort((a, b) => a - b);
  const n = values.length;
  if (n === 0) return 0;

  const total = values.reduce((sum, v) => sum + v, 0);
  if (total === 0) return 0;

  let cumulative = 0;
  let weightedSum = 0;
  for (let i = 0; i < n; i++) {
    cumulative += values[i];
    weightedSum += cumulative;
  }

  // Gini = (2 * sum(i * x_i) / (n * sum(x_i))) - (n + 1) / n
  // Using cumulative sums: Gini = (n + 1 - 2 * (sum of cumulative sums) / total) / n
  const gini = (n + 1 - (2 * weightedSum) / total) / n;
  return Math.min(1, Math.max(0, gini));
}

/**
 * Computes top-N holder concentration as a percentage of total supply.
 */
export function computeTopConcentration(
  holders: TokenHolder[],
  totalSupply: number,
  topN = 10,
): number {
  if (totalSupply <= 0 || holders.length === 0) return 0;
  const sorted = [...holders].sort((a, b) => b.balance - a.balance);
  const topSum = sorted.slice(0, topN).reduce((sum, h) => sum + h.balance, 0);
  return (topSum / totalSupply) * 100;
}

export function computeMetrics(distribution: TokenDistribution): DistributionMetrics {
  const { totalSupply, holders } = distribution;
  const balances = holders.map((h) => h.balance);
  return {
    totalSupply,
    holderCount: holders.length,
    top10Concentration: computeTopConcentration(holders, totalSupply, 10),
    giniCoefficient: computeGini(balances),
  };
}

function formatTokenAmount(amount: number): string {
  if (!Number.isFinite(amount)) return '—';
  return amount.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return `${value.toFixed(2)}%`;
}

function formatGini(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return value.toFixed(4);
}

function describeDecentralization(gini: number): string {
  if (gini < 0.3) return 'Well distributed';
  if (gini < 0.5) return 'Moderately concentrated';
  if (gini < 0.7) return 'Concentrated';
  return 'Highly concentrated';
}

export interface TokenDistributionDashboardProps {
  /** Optional override for the token contract address. */
  tokenAddress?: string;
  /** Optional callback invoked after each successful refresh. */
  onRefresh?: (metrics: DistributionMetrics) => void;
  /** Optional polling interval in ms. Disabled when 0 or undefined. */
  refreshIntervalMs?: number;
}

const TokenDistributionDashboard: React.FC<TokenDistributionDashboardProps> = ({
  tokenAddress,
  onRefresh,
  refreshIntervalMs = 0,
}) => {
  const [metrics, setMetrics] = useState<DistributionMetrics | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const isMountedRef = useRef(true);
  const requestIdRef = useRef(0);

  const fetchDistribution = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);

    try {
      const contract = getTokenContract(tokenAddress);
      const totalSupplyRaw = await contract.total_supply();
      const totalSupply = Number(totalSupplyRaw);

      let holders: TokenHolder[] = [];
      if (typeof contract.get_holders === 'function') {
        const rawHolders = await contract.get_holders();
        holders = (rawHolders ?? []).map((h: any) => ({
          address: String(h.address ?? h.holder ?? ''),
          balance: Number(h.balance ?? h.amount ?? 0),
        }));
      } else if (typeof contract.get_all_balances === 'function') {
        const rawBalances = await contract.get_all_balances();
        holders = Object.entries(rawBalances ?? {}).map(([address, balance]) => ({
          address,
          balance: Number(balance),
        }));
      }

      if (!isMountedRef.current || requestId !== requestIdRef.current) return;

      const computed = computeMetrics({ totalSupply, holders });
      setMetrics(computed);
      setLastUpdated(new Date());
      onRefresh?.(computed);
    } catch (err) {
      if (!isMountedRef.current || requestId !== requestIdRef.current) return;
      const message =
        err instanceof Error ? err.message : 'Failed to load token distribution data.';
      setError(message);
    } finally {
      if (isMountedRef.current && requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [tokenAddress, onRefresh]);

  useEffect(() => {
    isMountedRef.current = true;
    fetchDistribution();
    return () => {
      isMountedRef.current = false;
    };
  }, [fetchDistribution]);

  // Refresh on window focus and tab visibility changes.
  useEffect(() => {
    const handleFocus = () => {
      fetchDistribution();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchDistribution();
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchDistribution]);

  // Optional polling.
  useEffect(() => {
    if (!refreshIntervalMs || refreshIntervalMs <= 0) return;
    const interval = window.setInterval(fetchDistribution, refreshIntervalMs);
    return () => window.clearInterval(interval);
  }, [fetchDistribution, refreshIntervalMs]);

  const decentralizationLabel = useMemo(
    () => (metrics ? describeDecentralization(metrics.giniCoefficient) : ''),
    [metrics],
  );

  return (
    <section
      className="token-distribution-dashboard"
      aria-label="Token distribution dashboard"
      style={{
        background: 'var(--color-surface)',
        color: 'var(--color-text)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-lg, 12px)',
        padding: 'var(--spacing-lg, 24px)',
        boxShadow: 'var(--shadow-sm, 0 1px 2px rgba(0, 0, 0, 0.05))',
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 'var(--spacing-md, 16px)',
          marginBottom: 'var(--spacing-md, 16px)',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h2
            style={{
              margin: 0,
              fontSize: 'var(--font-size-lg, 1.25rem)',
              fontWeight: 600,
              color: 'var(--color-text)',
            }}
          >
            Token Distribution
          </h2>
          <p
            style={{
              margin: '4px 0 0',
              fontSize: 'var(--font-size-sm, 0.875rem)',
              color: 'var(--color-text-muted)',
            }}
          >
            Governance voting power decentralization overview
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-sm, 8px)' }}>
          <Link
            to="/governance/analytics"
            style={{
              color: 'var(--color-primary)',
              fontSize: 'var(--font-size-sm, 0.875rem)',
              textDecoration: 'none',
            }}
          >
            ← Governance Analytics
          </Link>
          <button
            type="button"
            onClick={fetchDistribution}
            disabled={loading}
            style={{
              background: 'var(--color-primary)',
              color: 'var(--color-on-primary, var(--color-surface))',
              border: 'none',
              borderRadius: 'var(--radius-md, 8px)',
              padding: '6px 12px',
              fontSize: 'var(--font-size-sm, 0.875rem)',
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.6 : 1,
            }}
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          style={{
            background: 'var(--color-error-bg, var(--color-surface-alt))',
            color: 'var(--color-error)',
            border: '1px solid var(--color-error)',
            borderRadius: 'var(--radius-md, 8px)',
            padding: 'var(--spacing-sm, 8px) var(--spacing-md, 16px)',
            marginBottom: 'var(--spacing-md, 16px)',
            fontSize: 'var(--font-size-sm, 0.875rem)',
          }}
        >
          {error}
        </div>
      )}

      {loading && !metrics ? (
        <div
          aria-busy="true"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 'var(--spacing-md, 16px)',
          }}
        >
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              style={{
                background: 'var(--color-surface-alt)',
                borderRadius: 'var(--radius-md, 8px)',
                height: '96px',
                animation: 'pulse 1.5s ease-in-out infinite',
              }}
            />
          ))}
        </div>
      ) : metrics ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 'var(--spacing-md, 16px)',
          }}
        >
          <MetricCard
            label="Total Supply"
            value={formatTokenAmount(metrics.totalSupply)}
            hint={`${metrics.holderCount} holder${metrics.holderCount === 1 ? '' : 's'}`}
          />
          <MetricCard
            label="Top 10 Holder Concentration"
            value={formatPercent(metrics.top10Concentration)}
            hint="Share of supply held by top 10 addresses"
          />
          <MetricCard
            label="Gini Coefficient"
            value={formatGini(metrics.giniCoefficient)}
            hint={decentralizationLabel}
          />
        </div>
      ) : (
        <p style={{ color: 'var(--color-text-muted)', margin: 0 }}>No distribution data available.</p>
      )}

      {lastUpdated && (
        <footer
          style={{
            marginTop: 'var(--spacing-md, 16px)',
            fontSize: 'var(--font-size-xs, 0.75rem)',
            color: 'var(--color-text-muted)',
          }}
        >
          Last updated: {lastUpdated.toLocaleTimeString()}
        </footer>
      )}
    </section>
  );
};

interface MetricCardProps {
  label: string;
  value: string;
  hint?: string;
}

const MetricCard: React.FC<MetricCardProps> = ({ label, value, hint }) => (
  <div
    style={{
      background: 'var(--color-surface-alt)',
      border: '1px solid var(--color-border)',
      borderRadius: 'var(--radius-md, 8px)',
      padding: 'var(--spacing-md, 16px)',
      display: 'flex',
      flexDirection: 'column',
      gap: '4px',
    }}
  >
    <span
      style={{
        fontSize: 'var(--font-size-xs, 0.75rem)',
        color: 'var(--color-text-muted)',
        textTransform: 'uppercase',
        letterSpacing: '0.04em',
      }}
    >
      {label}
    </span>
    <span
      style={{
        fontSize: 'var(--font-size-xl, 1.5rem)',
        fontWeight: 700,
        color: 'var(--color-text)',
      }}
    >
      {value}
    </span>
    {hint && (
      <span
        style={{
          fontSize: 'var(--font-size-xs, 0.75rem)',
          color: 'var(--color-text-muted)',
        }}
      >
        {hint}
      </span>
    )}
  </div>
);

export default TokenDistributionDashboard;