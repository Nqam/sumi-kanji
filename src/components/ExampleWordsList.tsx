import type { KanjiExample } from '../types/kanji';

interface ExampleWordsListProps {
  targetKanji: string;
  examples: KanjiExample[];
  maxItems?: number;
  compact?: boolean;
}

function HighlightedWord({ word, target }: { word: string; target: string }) {
  const chars = Array.from(word);
  return (
    <span className="jp" style={{ fontWeight: 600, fontSize: 15 }}>
      {chars.map((ch, idx) =>
        ch === target ? (
          <span key={idx} style={{ color: 'var(--accent)', fontWeight: 700 }}>
            {ch}
          </span>
        ) : (
          <span key={idx}>{ch}</span>
        )
      )}
    </span>
  );
}

export function ExampleWordsList({
  targetKanji,
  examples,
  maxItems = 4,
  compact = false,
}: ExampleWordsListProps) {
  const visible = examples.slice(0, maxItems);
  if (visible.length === 0) return null;

  return (
    <div className={`example-list ${compact ? 'compact' : ''}`}>
      {visible.map((ex) => (
        <div key={ex.w} className="example-row">
          <div className="row" style={{ gap: 6, flexWrap: 'wrap', flexShrink: 0 }}>
            <HighlightedWord word={ex.w} target={targetKanji} />
            <span className="jp small muted">({ex.r})</span>
          </div>
          <div className="small muted" style={{ textAlign: 'right', lineHeight: 1.32 }}>
            {ex.ru}
          </div>
        </div>
      ))}
    </div>
  );
}
