import { describe, expect, it } from 'vitest';
import { cardHeightToPlayer, MIN_CARD_HEIGHT } from '../utils/layout';

describe('card height', () => {
  it('reaches from the card top to the bottom of the player', () => {
    expect(cardHeightToPlayer(80 + 540.4, 80)).toBe(540);
  });

  it('falls back when the player is not beside the card, as in theater mode', () => {
    expect(cardHeightToPlayer(500, 700)).toBeNull();
    expect(cardHeightToPlayer(100 + MIN_CARD_HEIGHT - 1, 100)).toBeNull();
  });
});
