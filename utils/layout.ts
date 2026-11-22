// Sizing for the sidebar card so it lines up with YouTube's video player.

// Below this the card would be too short to use (e.g. theater mode, where the sidebar sits below the player).
export const MIN_CARD_HEIGHT = 240;

/**
 * Returns the card height (px) that makes its bottom meet the bottom of the player, or null when that would be too
 * short, which happens when the player isn't beside the card.
 */
export function cardHeightToPlayer(playerBottom: number, cardTop: number): number | null {
  const height = Math.round(playerBottom - cardTop);
  return height >= MIN_CARD_HEIGHT ? height : null;
}
