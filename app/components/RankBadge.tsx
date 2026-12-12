import { useId } from 'react';

export interface RankingInfo {
  kind: 'pinned' | 'boosted';
  position: number;
  reason: string;
  /** Rule name from Settings, when the presenter named it. */
  ruleName?: string;
}

function PinIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16 3a1 1 0 0 1 .7 1.7L15.4 6l2.6 5.2 1.3-1.3a1 1 0 1 1 1.4 1.4l-3.3 3.3-1.4-1.4-3.6 3.6.3 3.9a1 1 0 0 1-1.7.8L7.3 17.3l-3.6 3.6a1 1 0 0 1-1.4-1.4l3.6-3.6-4.2-3.7a1 1 0 0 1 .8-1.7l3.9.3 3.6-3.6-1.4-1.4L11.9 2.5a1 1 0 0 1 1.4 1.4L12 5.2l5.2 2.6 1.3-1.3L16 4" />
    </svg>
  );
}

function BoostIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 19V5" />
      <path d="M5 12l7-7 7 7" />
    </svg>
  );
}

/**
 * Badge on a result card that a rule placed, with a tooltip (hover or keyboard focus) saying why.
 * Demo storytelling only: it explains the ranking, it doesn't change it.
 */
export default function RankBadge({ ranking }: { ranking?: RankingInfo }) {
  const tipId = useId();
  if (!ranking) return null;
  const pinned = ranking.kind === 'pinned';
  return (
    <div className={`rank-badge rank-badge-${ranking.kind}`}>
      <button type="button" className="rank-badge-chip" aria-describedby={tipId} onClick={(e) => e.preventDefault()}>
        {pinned ? <PinIcon /> : <BoostIcon />}
        <span>{pinned ? `Pinned · #${ranking.position}` : 'Boosted'}</span>
      </button>
      <div role="tooltip" id={tipId} className="rank-tooltip">
        <div className="rank-tooltip-head">
          {pinned ? <PinIcon /> : <BoostIcon />}
          <strong>{pinned ? 'Pinned by a merchandising rule' : 'Boosted by a ranking rule'}</strong>
        </div>
        {ranking.ruleName && (
          <div className="rank-tooltip-rule">
            Rule: <strong>{ranking.ruleName}</strong>
          </div>
        )}
        <p>{ranking.reason}</p>
        <div className="rank-tooltip-foot">
          {pinned ? 'Without the rule, this item would rank by relevance only.' : 'Boosts raise a result without fixing its position.'}
        </div>
      </div>
    </div>
  );
}
