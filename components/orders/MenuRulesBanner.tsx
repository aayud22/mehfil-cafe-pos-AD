import { Clock3 } from 'lucide-react';
import type { MenuRules } from '@/hooks/useMenuRules';

// Shows which time-based menu or happy hour is running now
export function MenuRulesBanner({ rules }: { rules: MenuRules | null }) {
  if (!rules || rules.active_slots.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300">
      <Clock3 className="h-4 w-4 shrink-0" />
      {rules.active_slots.map((s) => (
        <span key={`${s.kind}-${s.name}`}>
          {s.kind === 'happy_hour' ? 'Happy Hour' : 'Now serving'}: {s.name} (till {s.end_time.slice(0, 5)})
        </span>
      ))}
    </div>
  );
}
