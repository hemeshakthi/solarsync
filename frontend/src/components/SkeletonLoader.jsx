/**
 * SkeletonLoader
 *
 * Props:
 *   lines  – number of skeleton rows (default 3)
 *   card   – if true, wraps in a card border
 */
export default function SkeletonLoader({ lines = 3, card = false }) {
  const rows = Array.from({ length: lines });

  const content = (
    <div className="space-y-2.5 animate-pulse">
      {rows.map((_, i) => (
        <div
          key={i}
          className="h-3 rounded-full bg-gray-700/60"
          style={{ width: `${100 - i * 12}%` }}
        />
      ))}
    </div>
  );

  if (card) {
    return (
      <div className="bg-gray-800/40 border border-gray-700/30 rounded-xl p-4">
        {content}
      </div>
    );
  }

  return content;
}
