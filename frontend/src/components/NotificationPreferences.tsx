/**
 * NotificationPreferences — Issue #130
 *
 * Lets connected users configure which governance events they want to be
 * notified about.  Preferences are persisted in localStorage (keyed per
 * wallet address) AND synced to the notification-service subscription API
 * whenever a toggle changes.
 *
 * Supported events:
 *   - proposal_created   — a new proposal has been submitted
 *   - voting_ending_soon — voting closes within 24 hours
 *   - result_announced   — a proposal has been finalised (Passed / Rejected)
 */

import { useState, useEffect, useCallback } from 'react';
import { config } from '../config';
import {
  listSubscriptions,
  createSubscription,
  deleteSubscription,
  type Subscription,
  type SubscriptionChannel,
} from '../services/subscriptions';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface NotificationPrefs {
  proposal_created: boolean;
  voting_ending_soon: boolean;
  result_announced: boolean;
}

const DEFAULT_PREFS: NotificationPrefs = {
  proposal_created: false,
  voting_ending_soon: false,
  result_announced: false,
};

const PREF_LABELS: Record<keyof NotificationPrefs, string> = {
  proposal_created: 'New proposal submitted',
  voting_ending_soon: 'Voting ending soon (< 24 h)',
  result_announced: 'Result announced',
};

// ─── Storage helpers ──────────────────────────────────────────────────────────

function prefsKey(walletAddress: string): string {
  return `cosmosvote:notification_prefs:${walletAddress}`;
}

function loadPrefs(walletAddress: string): NotificationPrefs {
  try {
    const raw = localStorage.getItem(prefsKey(walletAddress));
    if (!raw) return { ...DEFAULT_PREFS };
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) } as NotificationPrefs;
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePrefs(walletAddress: string, prefs: NotificationPrefs): void {
  try {
    localStorage.setItem(prefsKey(walletAddress), JSON.stringify(prefs));
  } catch {
    // Storage unavailable — silently ignore
  }
}

// ─── Notification service API ─────────────────────────────────────────────────

/**
 * Calls the notification-service subscription endpoint.
 *
 * POST /subscribe   { address, events[] }  → subscribe to listed events
 * DELETE /subscribe { address }            → unsubscribe from all
 *
 * This is a best-effort call; UI feedback is shown but a failure does not
 * block the local preference update.
 */
async function syncSubscription(
  walletAddress: string,
  prefs: NotificationPrefs,
): Promise<void> {
  const activeEvents = (Object.keys(prefs) as (keyof NotificationPrefs)[]).filter(k => prefs[k]);

  const notifBaseUrl = (config as Record<string, unknown>).notificationServiceUrl as string | undefined
    ?? import.meta.env.VITE_NOTIFICATION_SERVICE_URL
    ?? '/api/notifications';

  if (activeEvents.length === 0) {
    // Unsubscribe all
    await fetch(`${notifBaseUrl}/subscribe`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: walletAddress }),
    });
  } else {
    await fetch(`${notifBaseUrl}/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: walletAddress, events: activeEvents }),
    });
  }
}

// ─── Delivery status helpers ──────────────────────────────────────────────────

function deliveryStatusLabel(sub: Subscription): string {
  const status = sub.lastDeliveryStatus ?? sub.lastDelivery?.status;
  if (!status) return 'No deliveries yet';
  const at = sub.lastDeliveryAt ?? sub.lastDelivery?.at;
  const when = at ? new Date(at).toLocaleString() : '';
  return when ? `${status} · ${when}` : status;
}

function deliveryStatusColor(sub: Subscription): string {
  const status = (sub.lastDeliveryStatus ?? sub.lastDelivery?.status ?? '').toLowerCase();
  if (status === 'delivered' || status === 'success' || status === 'ok') return 'var(--color-success)';
  if (status === 'failed' || status === 'error' || status === 'bounced') return 'var(--color-danger)';
  return 'var(--color-text-muted)';
}

// ─── Component ────────────────────────────────────────────────────────────────

interface Props {
  walletAddress: string;
}

type SyncState = 'idle' | 'syncing' | 'ok' | 'error';

export function NotificationPreferences({ walletAddress }: Props) {
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadPrefs(walletAddress));
  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [expanded, setExpanded] = useState(false);

  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [subsLoading, setSubsLoading] = useState(false);
  const [subsError, setSubsError] = useState<string | null>(null);

  const [channel, setChannel] = useState<SubscriptionChannel>('email');
  const [destination, setDestination] = useState('');
  const [adding, setAdding] = useState(false);

  // Reload prefs if the wallet changes
  useEffect(() => {
    setPrefs(loadPrefs(walletAddress));
    setSyncState('idle');
  }, [walletAddress]);

  // Load current subscriptions from the backend API
  const loadSubscriptions = useCallback(async () => {
    if (!walletAddress) return;
    setSubsLoading(true);
    setSubsError(null);
    try {
      const list = await listSubscriptions(walletAddress);
      setSubscriptions(list);
    } catch {
      setSubsError('Could not load subscriptions');
    } finally {
      setSubsLoading(false);
    }
  }, [walletAddress]);

  useEffect(() => {
    void loadSubscriptions();
  }, [loadSubscriptions]);

  const handleToggle = useCallback(
    async (event: keyof NotificationPrefs) => {
      const prev = prefs;
      const next: NotificationPrefs = { ...prefs, [event]: !prefs[event] };
      setPrefs(next);
      savePrefs(walletAddress, next);

      setSyncState('syncing');
      try {
        await syncSubscription(walletAddress, next);
        setSyncState('ok');
      } catch {
        // Roll back optimistic update
        setPrefs(prev);
        savePrefs(walletAddress, prev);
        setSyncState('error');
      }
    },
    [prefs, walletAddress],
  );

  const handleUnsubscribeAll = useCallback(async () => {
    const prev = prefs;
    const next = { ...DEFAULT_PREFS };
    setPrefs(next);
    savePrefs(walletAddress, next);
    setSyncState('syncing');
    try {
      await syncSubscription(walletAddress, next);
      setSyncState('ok');
    } catch {
      setPrefs(prev);
      savePrefs(walletAddress, prev);
      setSyncState('error');
    }
  }, [prefs, walletAddress]);

  const handleAddSubscription = useCallback(async () => {
    const trimmed = destination.trim();
    if (!trimmed || adding) return;
    const tempId = `temp-${Date.now()}`;
    const optimistic: Subscription = {
      id: tempId,
      address: walletAddress,
      channel,
      destination: trimmed,
      events: (Object.keys(prefs) as (keyof NotificationPrefs)[]).filter(k => prefs[k]),
    };
    setSubscriptions(prev => [...prev, optimistic]);
    setDestination('');
    setAdding(true);
    setSubsError(null);
    try {
      const created = await createSubscription({
        address: walletAddress,
        channel,
        destination: trimmed,
        events: optimistic.events,
      });
      setSubscriptions(prev => prev.map(s => (s.id === tempId ? created : s)));
    } catch {
      // Roll back optimistic add
      setSubscriptions(prev => prev.filter(s => s.id !== tempId));
      setDestination(trimmed);
      setSubsError('Could not add subscription');
    } finally {
      setAdding(false);
    }
  }, [adding, channel, destination, prefs, walletAddress]);

  const handleRemoveSubscription = useCallback(async (sub: Subscription) => {
    const prev = subscriptions;
    setSubscriptions(list => list.filter(s => s.id !== sub.id));
    setSubsError(null);
    try {
      await deleteSubscription(sub.id);
    } catch {
      // Roll back optimistic removal
      setSubscriptions(prev);
      setSubsError('Could not remove subscription');
    }
  }, [subscriptions]);

  const hasAny = Object.values(prefs).some(Boolean);

  return (
    <section
      aria-label="Notification preferences"
      style={{
        marginTop: '0.75rem',
        border: '1px solid var(--color-border)',
        borderRadius: 8,
        overflow: 'hidden',
        background: 'var(--color-surface)',
      }}
    >
      {/* Header / toggle */}
      <button
        type="button"
        onClick={() => setExpanded(e => !e)}
        aria-expanded={expanded}
        aria-controls="notif-prefs-body"
        style={{
          width: '100%',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '0.6rem 0.85rem',
          background: 'var(--color-surface-alt)',
          border: 'none',
          cursor: 'pointer',
          fontSize: '0.82rem',
          fontWeight: 600,
          color: 'var(--color-text)',
          textAlign: 'left',
        }}
      >
        <span><span aria-hidden="true">🔔</span> Notifications {hasAny && <span style={{ color: '#2563eb' }}>({Object.values(prefs).filter(Boolean).length} active)</span>}</span>
        <span aria-hidden="true">{expanded ? '▲' : '▼'}</span>
      </button>

      {expanded && (
        <div
          id="notif-prefs-body"
          style={{ padding: '0.75rem 0.85rem', background: 'var(--color-surface)' }}
        >
          {/* Sync status */}
          {syncState === 'syncing' && (
            <p style={{ fontSize: '0.72rem', color: '#64748b', margin: '0 0 0.5rem' }} aria-live="polite">
              <span aria-hidden="true">⏳</span> Saving preferences…
            </p>
          )}
          {syncState === 'ok' && (
            <p style={{ fontSize: '0.72rem', color: '#16a34a', margin: '0 0 0.5rem' }} aria-live="polite">
              <span aria-hidden="true">✅</span> Preferences saved
            </p>
          )}
          {syncState === 'error' && (
            <p style={{ fontSize: '0.72rem', color: '#dc2626', margin: '0 0 0.5rem' }} role="alert">
              <span aria-hidden="true">⚠️</span> Could not sync to server — preferences saved locally
            </p>
          )}

          {/* Toggle list */}
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            {(Object.keys(prefs) as (keyof NotificationPrefs)[]).map(event => (
              <li key={event} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label
                  htmlFor={`notif-${event}`}
                  style={{ fontSize: '0.8rem', color: 'var(--color-text)', cursor: 'pointer', flex: 1 }}
                >
                  {PREF_LABELS[event]}
                </label>
                {/* Custom accessible toggle */}
                <button
                  id={`notif-${event}`}
                  type="button"
                  role="switch"
                  aria-checked={prefs[event]}
                  aria-label={`${PREF_LABELS[event]} notifications ${prefs[event] ? 'on' : 'off'}`}
                  onClick={() => handleToggle(event)}
                  className="motion-toggle-track"
                  style={{
                    width: 40,
                    height: 22,
                    borderRadius: 11,
                    border: 'none',
                    background: prefs[event] ? 'var(--color-primary)' : 'var(--color-border)',
                    cursor: 'pointer',
                    position: 'relative',
                    flexShrink: 0,
                    padding: 0,
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="motion-toggle-thumb"
                    style={{
                      position: 'absolute',
                      top: 3,
                      left: prefs[event] ? 21 : 3,
                      width: 16,
                      height: 16,
                      borderRadius: '50%',
                      background: '#fff',
                      boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                    }}
                  />
                </button>
              </li>
            ))}
          </ul>

          {/* Unsubscribe all */}
          {hasAny && (
            <button
              type="button"
              onClick={handleUnsubscribeAll}
              style={{
                marginTop: '0.75rem',
                background: 'none',
                color: 'var(--color-danger)',
                border: '1px solid var(--color-danger-border)',
                borderRadius: 5,
                padding: '0.3rem 0.7rem',
                fontSize: '0.75rem',
                cursor: 'pointer',
                width: '100%',
              }}
            >
              Unsubscribe from all notifications
            </button>
          )}

          {/* Subscription channels */}
          <div style={{ marginTop: '1rem', borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem' }}>
            <h4 style={{ margin: '0 0 0.5rem', fontSize: '0.8rem', color: 'var(--color-text)' }}>
              Delivery channels
            </h4>

            {subsLoading && (
              <p style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)', margin: '0 0 0.5rem' }} aria-live="polite">
                ⏳ Loading subscriptions…
              </p>
            )}
            {subsError && (
              <p style={{ fontSize: '0.72rem', color: 'var(--color-danger)', margin: '0 0 0.5rem' }} role="alert">
                ⚠️ {subsError}
              </p>
            )}

            {subscriptions.length === 0 && !subsLoading ? (
              <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', margin: '0 0 0.5rem' }}>
                No email or webhook subscriptions yet.
              </p>
            ) : (
              <ul style={{ listStyle: 'none', margin: '0 0 0.6rem', padding: 0, display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {subscriptions.map(sub => (
                  <li
                    key={sub.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '0.4rem 0.5rem',
                      border: '1px solid var(--color-border)',
                      borderRadius: 6,
                      background: 'var(--color-surface-alt)',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.78rem', color: 'var(--color-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        <span style={{ fontWeight: 600, textTransform: 'capitalize' }}>{sub.channel}</span>
                        {' · '}
                        {sub.destination}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: deliveryStatusColor(sub) }}>
                        {deliveryStatusLabel(sub)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveSubscription(sub)}
                      aria-label={`Remove ${sub.channel} subscription ${sub.destination}`}
                      style={{
                        background: 'none',
                        border: '1px solid var(--color-danger-border)',
                        color: 'var(--color-danger)',
                        borderRadius: 5,
                        padding: '0.2rem 0.5rem',
                        fontSize: '0.72rem',
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {/* Add subscription form */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <select
                  aria-label="Subscription channel"
                  value={channel}
                  onChange={e => setChannel(e.target.value as SubscriptionChannel)}
                  style={{
                    fontSize: '0.78rem',
                    padding: '0.3rem 0.4rem',
                    borderRadius: 5,
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-surface)',
                    color: 'var(--color-text)',
                  }}
                >
                  <option value="email">Email</option>
                  <option value="webhook">Webhook</option>
                </select>
                <input
                  type={channel === 'email' ? 'email' : 'url'}
                  aria-label={channel === 'email' ? 'Email address' : 'Webhook URL'}
                  placeholder={channel === 'email' ? 'you@example.com' : 'https://example.com/hook'}
                  value={destination}
                  onChange={e => setDestination(e.target.value)}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    fontSize: '0.78rem',
                    padding: '0.3rem 0.4rem',
                    borderRadius: 5,
                    border: '1px solid var(--color-border)',
                    background: 'var(--color-surface)',
                    color: 'var(--color-text)',
                  }}
                />
              </div>
              <button
                type="button"
                onClick={handleAddSubscription}
                disabled={adding || destination.trim().length === 0}
                style={{
                  background: 'var(--color-primary)',
                  color: 'var(--color-on-primary)',
                  border: 'none',
                  borderRadius: 5,
                  padding: '0.35rem 0.7rem',
                  fontSize: '0.75rem',
                  cursor: adding || destination.trim().length === 0 ? 'not-allowed' : 'pointer',
                  opacity: adding || destination.trim().length === 0 ? 0.6 : 1,
                }}
              >
                {adding ? 'Adding…' : `Add ${channel} subscription`}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
