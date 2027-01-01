// Browser side of source tracking: remember where this browser first came
// from and tell the server once. Never affects the game if it fails.

import { getPlayerId, PLAYER_KEY } from '@/lib/daily-client';
import { sourceFor } from '@/lib/source';

const SOURCE_KEY = 'justthink:source';
const SENT_KEY = 'justthink:source-sent';

export async function recordVisit(): Promise<void> {
  try {
    const store = window.localStorage;
    let source = store.getItem(SOURCE_KEY);
    if (!source) {
      // Someone who already has a player id was here before this link.
      source = store.getItem(PLAYER_KEY) ? 'direct' : sourceFor(window.location.href, document.referrer);
      store.setItem(SOURCE_KEY, source);
    }

    // Drop the tag from the address bar, so a copied address doesn't pass it on.
    const url = new URL(window.location.href);
    if (url.searchParams.has('from')) {
      url.searchParams.delete('from');
      window.history.replaceState(window.history.state, '', url);
    }

    if (store.getItem(SENT_KEY)) return;
    const playerId = getPlayerId();
    if (!playerId) return;
    const response = await fetch('/api/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId, source }),
    });
    // If it couldn't be saved, the next visit tries again with the same source.
    if (response.ok) store.setItem(SENT_KEY, '1');
  } catch {
    // Storage blocked or offline: this visitor just isn't counted.
  }
}
