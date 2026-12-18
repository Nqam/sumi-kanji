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
    <span className="jp example-word-jp">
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
          <div className="row" style={{ gap: 6, flexWrap: 'wrap', minWidth: 0, maxWidth: '100%' }}>
            <HighlightedWord word={ex.w} target={targetKanji} />
            <span className="jp muted example-word-reading">({ex.r})</span>
          </div>
          <div className="muted example-word-ru">
            {ex.ru}
          </div>
        </div>
      ))}
    </div>
  );
}
