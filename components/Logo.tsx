/**
 * The extension's logo (assets/logo.svg): a magnifying glass over a play button. The ring, play button and handle are
 * drawn in `currentColor`, so the surrounding CSS picks the colour: the brand red (#ff0033) in the popup and card header,
 * white on the launcher. The lens is filled white as in the SVG, except where `lensFill` says otherwise (the launcher
 * passes "none", since a white lens would hide its white play button). public/icon/*.png are rendered from the SVG.
 */
export default function Logo({ size = 20, lensFill = '#ffffff' }: { size?: number; lensFill?: string }) {
  return (
    // viewBox is cropped to the mark (ring, play button and handle) so it fills the given size.
    <svg width={size} height={size} viewBox="23 30 465 465" fill="none" aria-hidden="true">
      <circle cx="255.5" cy="210.5" r="160.5" fill={lensFill} stroke="currentColor" strokeWidth="40" />
      <path
        d="M332.978 207.963C334.844 209.14 334.844 211.86 332.978 213.037L220.101 284.241C218.103 285.501 215.5 284.066 215.5 281.704V139.296C215.5 136.934 218.103 135.499 220.101 136.759L332.978 207.963Z"
        fill="currentColor"
      />
      <line x1="160.271" y1="373.268" x2="102.268" y2="475.387" stroke="currentColor" strokeWidth="40" strokeLinecap="round" />
    </svg>
  );
}
