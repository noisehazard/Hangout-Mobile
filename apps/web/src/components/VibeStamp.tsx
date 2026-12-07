import { vibeStyle } from '@/lib/vibe-style';

/** The vibe as a small tinted label; "Hangout" when there is none. */
export function VibeStamp({ vibe }: { vibe: string | null }) {
  const { tint, ink } = vibeStyle(vibe);
  return (
    <span className="stamp" style={{ background: tint, color: ink }}>
      {vibe ?? 'Hangout'}
    </span>
  );
}
