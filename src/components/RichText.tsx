import React from 'react';

interface RichTextProps {
  text: string;
  className?: string;
}

/**
 * Renders mixed Arabic / English / numbers text safely.
 * Inline backtick code like `print(x)` is wrapped in an isolated LTR element
 * so punctuation and brackets never flip inside RTL paragraphs.
 */
export const RichText: React.FC<RichTextProps> = ({ text, className = '' }) => {
  if (!text) return null;

  const parts = text.split(/(`[^`]+`)/g);
  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
          return (
            <code
              key={idx}
              className="inline-ltr font-mono text-[0.92em] px-1 py-0.2 rounded border border-current/25 bg-black/[0.04]"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
};
