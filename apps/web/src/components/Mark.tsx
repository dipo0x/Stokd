/** The Stokd mark: three rising bars, the same shape as the app icon. Takes the text colour around it. */
export function Mark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden style={{ display: 'block', flex: 'none' }}>
      <rect x="3" y="12.4" width="5" height="9.6" rx="2.5" />
      <rect x="9.5" y="7.6" width="5" height="14.4" rx="2.5" />
      <rect x="16" y="2" width="5" height="20" rx="2.5" />
    </svg>
  );
}
