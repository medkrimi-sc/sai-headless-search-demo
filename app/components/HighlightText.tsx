import React from 'react';

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export default function HighlightText({
  text,
  query,
  className = 'brand-highlight',
}: {
  text: string;
  query?: string;
  className?: string;
}) {
  const clean = (query || '').trim();
  if (!clean || !text) return <>{text}</>;

  const terms = Array.from(
    new Set(
      clean
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 1)
    )
  ).sort((a, b) => b.length - a.length);

  if (terms.length === 0) return <>{text}</>;

  const pattern = new RegExp(`(${terms.map(escapeRegex).join('|')})`, 'gi');
  const parts = text.split(pattern);

  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark key={idx} className={className}>
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </>
  );
}
