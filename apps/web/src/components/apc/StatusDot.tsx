/** Durum: renkli nokta + metin; renk anlamı tek başına taşımaz (status-* token'ları) */
export function StatusDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="apc-status">
      <span className="apc-status-dot" style={{ background: color }} aria-hidden />
      {label}
    </span>
  );
}
