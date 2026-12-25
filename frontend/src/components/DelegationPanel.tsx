import { useState, useEffect } from 'react';
import { fetchDelegation } from '../api';
import { isValidStellarAddress } from '../utils/stellarAddress';

interface Props {
  walletAddress: string;
}

type PanelState = 'idle' | 'delegating' | 'revoking';

export function DelegationPanel({ walletAddress }: Props) {
  const [currentDelegate, setCurrentDelegate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [panelState, setPanelState] = useState<PanelState>('idle');
  const [delegateInput, setDelegateInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const delegateFormatError =
    delegateInput.length > 0 && !isValidStellarAddress(delegateInput)
      ? 'Invalid Stellar address format. Enter a valid G… address (56 characters, valid checksum).'
      : null;

  useEffect(() => {
    setLoading(true);
    fetchDelegation(walletAddress)
      .then(setCurrentDelegate)
      .catch(() => {
        setCurrentDelegate(null);
        setError('Unable to load delegation status. Please try again.');
      })
      .finally(() => setLoading(false));
  }, [walletAddress]);

  function handleDelegate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!isValidStellarAddress(delegateInput)) {
      setError('Invalid Stellar address format. Enter a valid G… address (56 characters, valid checksum).');
      return;
    }
    if (delegateInput === walletAddress) {
      setError('You cannot delegate to yourself.');
      return;
    }
    // In a real app this would submit a signed transaction via the wallet SDK.
    // Here we optimistically update the UI to demonstrate the flow.
    setCurrentDelegate(delegateInput);
    setDelegateInput('');
    setPanelState('idle');
    setSuccess(`Voting power delegated to ${delegateInput.slice(0, 8)}…${delegateInput.slice(-6)}.`);
  }

  function handleRevoke() {
    setError(null);
    try {
      setCurrentDelegate(null);
      setPanelState('idle');
      setSuccess('Delegation revoked. Voting power returned to your account.');
    } catch {
      setError('Failed to revoke delegation. Please try again.');
    }
  }

  return (
    <section
      aria-label="Delegation management"
      style={{
        background: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: 10,
        padding: '1.25rem',
        marginBottom: '1.5rem',
      }}
    >
      <h2 style={{ margin: '0 0 1rem', fontSize: '1rem', color: '#1e293b' }}>
        <span aria-hidden="true">🗳️</span> Vote Delegation
      </h2>

      {loading ? (
        <p style={{ color: 'var(--color-text-muted)', fontSize: '0.875rem' }}>Loading delegation status…</p>
      ) : (
        <>
          {/* Current delegation status */}
          <div
            role="status"
            aria-live="polite"
            style={{
              background: currentDelegate ? 'var(--color-info-bg)' : 'var(--color-surface-alt)',
              border: `1px solid ${currentDelegate ? 'var(--color-info-border)' : 'var(--color-border)'}`,
              borderRadius: 8,
              padding: '0.75rem 1rem',
              marginBottom: '1rem',
              fontSize: '0.875rem',
            }}
          >
            {currentDelegate ? (
              <>
                <span style={{ color: 'var(--color-info)', fontWeight: 600 }}>Delegating to: </span>
                <code style={{ color: 'var(--color-text)', wordBreak: 'break-all' }}>
                  {currentDelegate.slice(0, 8)}…{currentDelegate.slice(-6)}
                </code>
                <span
                  title={currentDelegate}
                  style={{ marginLeft: '0.5rem', cursor: 'help', color: 'var(--color-text-muted)' }}
                  aria-label={`Full address: ${currentDelegate}`}
                >
                  <span aria-hidden="true">ℹ️</span>
                </span>
              </>
            ) : (
              <span style={{ color: 'var(--color-text-muted)' }}>No active delegation — you vote with your own balance.</span>
            )}
          </div>

          {/* Success / error messages */}
          {success && (
            <p role="status" style={{ color: '#16a34a', fontSize: '0.8rem', marginBottom: '0.75rem' }}>
              <span aria-hidden="true">✅</span> {success}
            </p>
          )}
          {error && (
            <p role="alert" style={{ color: '#dc2626', fontSize: '0.8rem', marginBottom: '0.75rem' }}>
              <span aria-hidden="true">⚠️</span> {error}
            </p>
          )}

          {/* Actions */}
          {panelState === 'idle' && (
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {!currentDelegate && (
                <button
                  onClick={() => { setPanelState('delegating'); setSuccess(null); }}
                  style={btnStyle('var(--color-primary)')}
                  aria-label="Set a delegate for your voting power"
                >
                  Delegate voting power
                </button>
              )}
              {currentDelegate && (
                <button
                  onClick={() => { setPanelState('revoking'); setSuccess(null); }}
                  style={btnStyle('var(--color-danger)')}
                  aria-label="Revoke current delegation"
                >
                  Revoke delegation
                </button>
              )}
            </div>
          )}

          {/* Delegate form */}
          {panelState === 'delegating' && (
            <form onSubmit={handleDelegate} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label htmlFor="delegate-address" style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                Delegate address (Stellar G… address)
              </label>
              <input
                id="delegate-address"
                type="text"
                value={delegateInput}
                onChange={e => {
                  setDelegateInput(e.target.value.trim());
                  setError(null);
                }}
                placeholder="GABC…XYZ"
                autoComplete="off"
                aria-invalid={delegateFormatError ? true : undefined}
                aria-describedby={delegateFormatError ? 'delegate-address-error' : undefined}
                style={{
                  padding: '0.5rem 0.75rem',
                  border: `1px solid ${delegateFormatError ? '#dc2626' : '#cbd5e1'}`,
                  borderRadius: 6,
                  fontSize: '0.875rem',
                  fontFamily: 'monospace',
                  background: 'var(--color-input-bg)',
                  color: 'var(--color-text)',
                }}
              />
              {delegateFormatError && (
                <p
                  id="delegate-address-error"
                  role="alert"
                  style={{ color: '#dc2626', fontSize: '0.8rem', margin: 0 }}
                >
                  ⚠️ {delegateFormatError}
                </p>
              )}
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="submit"
                  disabled={delegateFormatError !== null}
                  style={btnStyle('#2563eb')}
                >
                  Confirm delegation
                </button>
                <button
                  type="button"
                  onClick={() => { setPanelState('idle'); setDelegateInput(''); setError(null); }}
                  style={btnStyle('var(--color-text-muted)')}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* Revoke confirmation */}
          {panelState === 'revoking' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <p style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)', margin: 0 }}>
                Are you sure you want to revoke your delegation? Your voting power will return to your account.
              </p>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button onClick={handleRevoke} style={btnStyle('var(--color-danger)')}>Yes, revoke</button>
                <button
                  onClick={() => { setPanelState('idle'); setError(null); }}
                  style={btnStyle('var(--color-text-muted)')}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function btnStyle(bg: string): React.CSSProperties {
  return {
    background: bg,
    color: 'var(--color-on-primary)',
    border: 'none',
    borderRadius: 6,
    padding: '0.4rem 0.85rem',
    fontSize: '0.8rem',
    cursor: 'pointer',
  };
}

export default DelegationPanel;
