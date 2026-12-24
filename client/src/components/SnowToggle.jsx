import { Snowflake } from 'lucide-react';

export default function SnowToggle({ enabled, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={enabled}
      aria-label="Snow effect"
      title={enabled ? 'Turn snow off' : 'Turn snow on'}
      className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border transition
                  hover:bg-sand-100 dark:hover:bg-ink-800 ${
                    enabled ? 'border-glow text-glow' : 'border-sand-300 opacity-60 dark:border-ink-600'
                  }`}
    >
      <Snowflake className="h-5 w-5" aria-hidden />
    </button>
  );
}
