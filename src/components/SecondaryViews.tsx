import React from 'react';
import { HERO_NEWS_SLIDES, SERVER_RULES } from '../data/tenkaichiContent';

export type NavSection = 'inicio' | 'regras' | 'configuracoes' | 'noticias' | 'conta';

export const SecondaryView: React.FC<{
  section: Exclude<NavSection, 'inicio' | 'configuracoes' | 'conta'>;
}> = ({ section }) => {
  if (section === 'regras') {
    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="pb-5 border-b border-white/[0.08]">
          <h1 className="font-display-tenkaichi text-2xl font-bold text-white">Regras</h1>
          <p className="text-xs text-zinc-400 mt-1">Diretrizes de convivência e jogo justo no servidor.</p>
        </div>
        <div className="divide-y divide-white/[0.07]">
          {SERVER_RULES.map((rule) => (
            <div key={rule.title} className="py-5 space-y-1.5">
              <h3 className="text-sm font-semibold text-zinc-100">{rule.title}</h3>
              <p className="text-[13px] text-zinc-400 leading-relaxed max-w-[66ch]">{rule.desc}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="pb-5 border-b border-white/[0.08]">
        <h1 className="font-display-tenkaichi text-2xl font-bold text-white">Novidades</h1>
        <p className="text-xs text-zinc-400 mt-1">Atualizações, eventos e comunicados oficiais.</p>
      </div>
      <div className="divide-y divide-white/[0.07]">
        {HERO_NEWS_SLIDES.map((n) => (
          <article key={n.id} className="py-5 space-y-2">
            <div className="flex items-center gap-3">
              <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/12 text-amber-400">
                {n.badge}
              </span>
              <span className="font-mono-data text-[11px] text-zinc-500">{n.date}</span>
            </div>
            <h3 className="text-base font-semibold text-white">{n.title}</h3>
            <p className="text-[13px] text-zinc-400 leading-relaxed max-w-[66ch]">{n.description}</p>
          </article>
        ))}
      </div>
    </div>
  );
};
