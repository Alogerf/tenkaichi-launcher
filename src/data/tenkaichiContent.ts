export interface NewsSlide {
  id: string;
  badge: string;
  title: string;
  description: string;
  date: string;
}

export interface ShortNewsItem {
  id: string;
  date: string;
  title: string;
  color: 'amber' | 'sky' | 'blue' | 'purple' | 'pink';
}

export const HERO_NEWS_SLIDES: NewsSlide[] = [
  {
    id: 'awakening',
    badge: 'ATUALIZAÇÃO',
    title: 'Nova Temporada - O Despertar do Guerreiro!',
    description:
      'A nova temporada já está no ar! Novos sistemas, missões, transformações, Sala do Tempo e auto-login integrado pelo Tenkaichi Launcher.',
    date: '25 de Novembro de 2026',
  },
  {
    id: 'autologin',
    badge: 'NOVIDADE',
    title: 'Login Instantâneo pelo Launcher Oficial!',
    description:
      'Entre com sua conta Original (Microsoft) ou Pirata direto no Tenkaichi Launcher e pule a tela de login dentro do jogo automaticamente.',
    date: '23 de Novembro de 2026',
  },
  {
    id: 'combat',
    badge: 'BALANCEAMENTO',
    title: 'Impact Combat & Passivas Exclusivas Tenkaichi',
    description:
      'Novas animações de combate, efeitos de aura, sistema de Clãs e otimizações de performance para Forge 1.20.1.',
    date: '20 de Novembro de 2026',
  },
  {
    id: 'events',
    badge: 'EVENTO',
    title: 'Torneio de Artes Marciais & Bosses Dimensionais',
    description:
      'Participe dos eventos de fim de semana, conquiste Fragmentos e Orbs exclusivos e suba no ranking do servidor.',
    date: '18 de Novembro de 2026',
  },
];

export const LATEST_NEWS_LIST: ShortNewsItem[] = [
  { id: '1', date: '25/11', title: 'Tenkaichi Launcher v1.0 disponível!', color: 'amber' },
  { id: '2', date: '23/11', title: 'Evento de Fim de Semana!', color: 'sky' },
  { id: '3', date: '21/11', title: 'Correções de bugs e melhorias.', color: 'blue' },
  { id: '4', date: '18/11', title: 'Sistema de Rank atualizado.', color: 'purple' },
  { id: '5', date: '15/11', title: 'Novos itens na loja.', color: 'pink' },
];

export const SERVER_RULES = [
  {
    title: '1. Respeito e Conduta',
    desc: 'Mantenha o respeito com todos os jogadores e membros da equipe. Racismo, assédio ou toxicidade grave resultam em banimento imediato.',
  },
  {
    title: '2. Proibido Uso de Trapaças / Macros',
    desc: 'Mods de vantagem injusta (X-Ray, KillAura, AutoClicker, SpeedHack) são estritamente proibidos. Use apenas o modpack oficial.',
  },
  {
    title: '3. Abuso de Bugs e Exploits',
    desc: 'Ao encontrar qualquer falha no mod ou servidor, reporte imediatamente no Discord da equipe. Explorar bugs resulta em punição e reset.',
  },
  {
    title: '4. Segurança da Conta',
    desc: 'Nunca compartilhe sua senha ou sessão. Contas Original e Pirata possuem proteção anti-roubo integrada no TenkaichiAuth.',
  },
  {
    title: '5. Comércio e Trocas',
    desc: 'Negociações dentro do servidor são de responsabilidade dos jogadores. Golpes comprovados são passíveis de punição.',
  },
];

export const GAME_SYSTEMS = [
  {
    name: 'Sala do Tempo (Solo & Grupo)',
    tag: 'PvE / Treino',
    desc: 'Desafios progressivos com fases cronometradas, multiplicadores de treino e recompensas especiais.',
  },
  {
    name: 'Passivas Raciais & Zenkai',
    tag: 'Combate',
    desc: 'Evolua através de batalhas intensas com passivas como Vampiric Strike, Battle Fury, Iron Skin e Zenkai.',
  },
  {
    name: 'Sistema de Clãs Tenkaichi',
    tag: 'Social',
    desc: 'Crie seu clã, personalize tags exclusivas e dispute território e rankings sazonais.',
  },
  {
    name: 'Auto-Login Tenkaichi Bridge',
    tag: 'Segurança',
    desc: 'Quem entra pelo Tenkaichi Launcher autentica automaticamente no servidor sem precisar digitar /login.',
  },
];
