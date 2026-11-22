/** Four-point sparkle: the extension's mark, used in the popup logo, the card header and the launcher. */
export default function SparkleIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M10 2l2.1 6.4L18.5 10.5l-6.4 2.1L10 19l-2.1-6.4L1.5 10.5l6.4-2.1z" fill="currentColor" />
      <path d="M19 13l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" fill="currentColor" opacity="0.75" />
    </svg>
  );
}
