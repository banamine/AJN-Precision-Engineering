// "Back to Main Guide View" button. Shown only on the full player page, and only when the viewer got there
// with Expand from the Main Guide View miniplayer. Leaving the player page by any other route clears it.
import { useEffect, useSyncExternalStore } from 'react';
import type { Destination } from '../types';
import { getReturnToGuide, setReturnToGuide, subscribeReturnToGuide } from './returnFlag';

export function MainGuideReturn({ destination, onNavigate }: { destination: Destination; onNavigate: (d: Destination) => void }) {
  const flagged = useSyncExternalStore(subscribeReturnToGuide, getReturnToGuide, getReturnToGuide);
  useEffect(() => { if (destination !== 'player') setReturnToGuide(false); }, [destination]);
  if (!flagged || destination !== 'player') return null;
  return (
    <button
      type="button"
      data-testid="main-guide-return"
      aria-label="Back to Main Guide View"
      onClick={() => { setReturnToGuide(false); onNavigate('main-guide'); }}
      style={{ position: 'fixed', left: 12, top: 'calc(var(--ajn-nav-h, 56px) + 8px)', zIndex: 65, minHeight: 40, padding: '6px 14px', borderRadius: 999, border: '2px solid #f3c15a', background: '#141827', color: '#f4f5f8', font: '600 13px system-ui, sans-serif', cursor: 'pointer', boxShadow: '0 8px 24px rgba(0,0,0,.5)' }}
    >
      ← Main Guide View
    </button>
  );
}
