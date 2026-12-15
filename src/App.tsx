import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ExternalLink,
  LogOut,
  MessageSquare,
  Minus,
  Rocket,
  ShieldCheck,
  ShoppingBag,
  Square,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import heroBg from './assets/hero-bg.png';
import appIcon from './assets/app-icon.png';
import type {
  LaunchProgressEvent,
  LauncherAccount,
  ServerStatus,
  TenkaichiConfig,
  UpdateStatusEvent,
} from '../shared/types';
import { HERO_NEWS_SLIDES } from './data/tenkaichiContent';
import {
  isHudMuted,
  playLaunchCharge,
  playNavClick,
  playScouterScan,
  setHudMuted,
} from './lib/scouterAudio';
import { getTenkaichiApi } from './lib/webFallbackApi';
import { AuthGateScreen } from './components/AuthGateScreen';
import type { NavSection } from './components/SecondaryViews';

const SettingsView = React.lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const AccountView = React.lazy(() =>
  import('./components/AccountView').then((m) => ({ default: m.AccountView }))
);
const SecondaryView = React.lazy(() =>
  import('./components/SecondaryViews').then((m) => ({ default: m.SecondaryView }))
);

const INITIAL_CONFIG: TenkaichiConfig = {
  appName: 'Tenkaichi',
  subtitle: 'O futuro dos guerreiros.',
  minecraftVersion: '1.20.1',
  forgeVersion: '47.4.10',
  lwjglVersion: '3.3.1',
  server: {
    name: 'Tenkaichi DMZ',
    host: 'sd-br9.blazebr.com',
    port: 25693,
    maxPlayers: 1000,
  },
  msaClientId: 'e7466207-be8c-4bee-b197-f640a5b91858',
  authApiUrl: 'https://tenkaichi-auth-api.tenkaichi-zero-site.workers.dev',
  bridgeSecret: 'tenkaichi-launcher-bridge-2026-v1',
  links: {
    store: 'https://tenkaichi-zero.tenkaichi-zero-site.workers.dev/',
    portalUrl: 'https://tenkaichi-zero.tenkaichi-zero-site.workers.dev/',
    discord: 'https://discord.gg/HMCtUBus5q',
    wiki: 'https://wiki.tenkaichidmz.com.br',
    support: 'https://discord.gg/HMCtUBus5q',
  },
};

const NAV_TABS: Array<{ id: NavSection; label: string }> = [
  { id: 'inicio', label: 'Início' },
  { id: 'regras', label: 'Regras' },
  { id: 'configuracoes', label: 'Configurações' },
];

export function App() {
  const api = useMemo(() => getTenkaichiApi(), []);
  const [config, setConfig] = useState<TenkaichiConfig>(INITIAL_CONFIG);
  const [section, setSection] = useState<NavSection>('inicio');
  const [accounts, setAccounts] = useState<LauncherAccount[]>([]);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [forceAuthGate, setForceAuthGate] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [newsIndex, setNewsIndex] = useState(0);
  const [newsPaused, setNewsPaused] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  const [serverStatus, setServerStatus] = useState<ServerStatus>({
    online: true,
    host: INITIAL_CONFIG.server.host,
    port: INITIAL_CONFIG.server.port,
    playersOnline: 0,
    playersMax: 1000,
    version: '1.20.1',
    latencyMs: 0,
    checkedAt: 0,
  });

  const [launchState, setLaunchState] = useState<LaunchProgressEvent>({
    phase: 'idle',
    message: 'Jogar Agora',
  });
  const [errorBanner, setErrorBanner] = useState('');
  const [copiedDiag, setCopiedDiag] = useState(false);
  const [pinging, setPinging] = useState(false);
  const [hudMuted, setHudMutedState] = useState(() => isHudMuted());
  const [appVersion, setAppVersion] = useState('1.0.0');
  const [updateStatus, setUpdateStatus] = useState<UpdateStatusEvent>({ phase: 'idle' });
  const [updateModalDismissed, setUpdateModalDismissed] = useState(false);
  const lastPromptVersionRef = useRef<string | undefined>(undefined);
  const recentLogsRef = useRef<string[]>([]);
  const isRunningRef = useRef(false);
  const launchClickLockRef = useRef(false);

  useEffect(() => {
    isRunningRef.current = launchState.phase === 'running';
    if (launchState.phase === 'idle' || launchState.phase === 'error' || launchState.phase === 'exited') {
      launchClickLockRef.current = false;
    }
  }, [launchState.phase]);

  useEffect(() => {
    void (async () => {
      const [cfg, accs, ver] = await Promise.all([
        api.getConfig(),
        api.listAccounts(),
        api.getAppVersion().catch(() => '1.0.0'),
      ]);
      setConfig(cfg);
      setAccounts(accs);
      setAppVersion(ver);
      setAccountsLoaded(true);
    })();
    void api.pingServer().then((ping) => setServerStatus(ping)).catch(() => {});

    const unsubProgress = api.onLaunchProgress((ev) => {
      setLaunchState(ev);
      if (ev.phase === 'error') {
        setErrorBanner(ev.message);
      }
    });

    const unsubLog = api.onGameLog((line) => {
      recentLogsRef.current = [...recentLogsRef.current.slice(-29), line];
    });

    const unsubUpdate = api.onUpdateStatus((ev) => {
      setUpdateStatus(ev);
      if (ev.phase === 'downloaded' && ev.version !== lastPromptVersionRef.current) {
        lastPromptVersionRef.current = ev.version;
        setUpdateModalDismissed(false);
      }
    });

    const pingIfVisibleIdle = () => {
      if (!document.hidden && !isRunningRef.current) {
        void api.pingServer().then(setServerStatus);
      }
    };

    const pingTimer = setInterval(pingIfVisibleIdle, 30000);
    document.addEventListener('visibilitychange', pingIfVisibleIdle);

    return () => {
      unsubProgress();
      unsubLog();
      unsubUpdate();
      clearInterval(pingTimer);
      document.removeEventListener('visibilitychange', pingIfVisibleIdle);
    };
  }, [api]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    if (section !== 'inicio' || newsPaused || HERO_NEWS_SLIDES.length <= 1) return;
    const timer = setInterval(() => {
      setNewsIndex((prev) => (prev + 1) % HERO_NEWS_SLIDES.length);
    }, 7000);
    return () => clearInterval(timer);
  }, [section, newsPaused]);

  const activeAccount = accounts.find((a) => a.active) || null;
  const showAuthGate = accountsLoaded && (!activeAccount || forceAuthGate);
  const featuredNews = HERO_NEWS_SLIDES[newsIndex] || HERO_NEWS_SLIDES[0];
  const isBusyLaunching =
    launchState.phase === 'checking_java' ||
    launchState.phase === 'downloading_java' ||
    launchState.phase === 'resolving_meta' ||
    launchState.phase === 'downloading_files' ||
    launchState.phase === 'launching';
  const isRunning = launchState.phase === 'running';

  const handlePlayClick = async () => {
    setErrorBanner('');
    if (!activeAccount) {
      setForceAuthGate(true);
      return;
    }
    if (launchClickLockRef.current || isRunning || isBusyLaunching) return;

    launchClickLockRef.current = true;
    setLaunchState({ phase: 'checking_java', message: 'Iniciando Tenkaichi...', percent: 2 });
    try {
      playLaunchCharge();
      await api.launchGame();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível iniciar o jogo.';
      setErrorBanner(msg);
      setLaunchState({ phase: 'error', message: msg });
    } finally {
      launchClickLockRef.current = false;
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#09090B] text-zinc-100 overflow-hidden select-none">
      {/* Unified Minimal Topbar */}
      <header className="h-12 shrink-0 border-b border-white/[0.07] bg-[#0A0A0C] px-5 flex items-center justify-between gap-4 drag-region z-20">
        <div className="flex items-center gap-7 no-drag min-w-0">
          {/* Brand */}
          <button
            type="button"
            onClick={() => {
              if (!showAuthGate) {
                playNavClick();
                setSection('inicio');
              }
            }}
            className="flex items-center gap-2.5 shrink-0 cursor-pointer"
          >
            <img
              src={appIcon}
              alt="Tenkaichi"
              className="w-6 h-6 rounded-md object-cover border border-white/10"
            />
            <span className="font-display-tenkaichi text-[15px] font-bold tracking-tight uppercase text-white">
              Tenkaichi
            </span>
          </button>

          {/* Horizontal Nav Tabs (hidden on auth screen) */}
          {!showAuthGate && (
            <nav className="flex items-center gap-1">
              {NAV_TABS.map((tab) => {
                const isActive = section === tab.id || (tab.id === 'inicio' && section === 'noticias');
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      playNavClick();
                      setSection(tab.id);
                    }}
                    className={`tk-press relative h-12 px-3 flex items-center text-[13px] font-medium cursor-pointer ${
                      isActive ? 'text-white' : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {tab.label}
                    {isActive && (
                      <span className="absolute left-3 right-3 bottom-0 h-[2px] bg-amber-400 rounded-t-full" />
                    )}
                  </button>
                );
              })}
            </nav>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2.5 no-drag shrink-0">
          {!showAuthGate && (
            <div ref={profileMenuRef} className="relative">
              <button
                onClick={() => setProfileMenuOpen((v) => !v)}
                className="tk-press flex items-center gap-2 rounded-md border border-white/[0.08] bg-zinc-900/80 hover:border-white/[0.16] hover:bg-zinc-800/80 pl-1.5 pr-2.5 py-1 cursor-pointer"
              >
                <div className="w-5 h-5 rounded bg-zinc-800 flex items-center justify-center text-zinc-300">
                  <User className="w-3 h-3" />
                </div>
                <span className="text-xs font-medium text-zinc-100">
                  {activeAccount ? activeAccount.username : 'Entrar'}
                </span>
                {activeAccount && (
                  <span
                    className={`text-[9px] font-semibold px-1.5 py-0.5 rounded ${
                      activeAccount.mode === 'msa'
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-amber-500/15 text-amber-400'
                    }`}
                  >
                    {activeAccount.mode === 'msa' ? 'ORIG' : 'PIRATA'}
                  </span>
                )}
                <ChevronDown
                  className={`w-3 h-3 text-zinc-500 transition-transform duration-150 ${
                    profileMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {profileMenuOpen && (
                <div className="tk-popover-enter absolute right-0 mt-1.5 w-52 rounded-lg border border-white/[0.1] bg-[#141417] shadow-[0_16px_40px_-8px_rgba(0,0,0,0.75)] p-1 z-50">
                  {activeAccount ? (
                    <>
                      <div className="px-3 py-2 text-xs border-b border-white/[0.07] mb-1">
                        <div className="font-semibold text-white truncate">{activeAccount.username}</div>
                        <div className="text-[11px] text-zinc-400 mt-0.5">
                          {activeAccount.mode === 'msa' ? 'Original (Microsoft)' : 'Conta Local'}
                        </div>
                      </div>
                      {activeAccount.mode === 'offline' && (
                        <button
                          onClick={() => {
                            playNavClick();
                            setSection('conta');
                            setProfileMenuOpen(false);
                          }}
                          className="tk-press w-full flex items-center gap-2 text-left px-3 py-2 rounded-md text-xs font-medium text-zinc-200 hover:bg-white/[0.06] cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                          <span>Conta &amp; Segurança</span>
                        </button>
                      )}
                      <button
                        onClick={async () => {
                          const next = await api.logoutActiveAccount();
                          setAccounts(next);
                          setForceAuthGate(true);
                          setProfileMenuOpen(false);
                        }}
                        className="tk-press w-full flex items-center gap-2 text-left px-3 py-2 rounded-md text-xs font-medium text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sair da Conta</span>
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setForceAuthGate(true);
                      }}
                      className="tk-press w-full text-left px-3 py-2 rounded-md text-xs font-medium text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                    >
                      Criar Conta / Entrar
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-0.5 pl-2 border-l border-white/[0.08]">
            <button
              onClick={() => {
                const next = !hudMuted;
                setHudMuted(next);
                setHudMutedState(next);
                if (!next) playNavClick();
              }}
              className="tk-press p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
              title={hudMuted ? 'Ativar sons do HUD' : 'Silenciar sons do HUD'}
            >
              {hudMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={() => api.windowControl('minimize')}
              className="tk-press p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
              title="Minimizar"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => api.windowControl('maximize')}
              className="tk-press p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
              title="Maximizar"
            >
              <Square className="w-3 h-3" />
            </button>
            <button
              onClick={() => api.windowControl('close')}
              className="tk-press p-1.5 rounded-md text-zinc-400 hover:text-rose-400 hover:bg-rose-500/15 cursor-pointer"
              title="Fechar"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      {showAuthGate ? (
        <AuthGateScreen
          hasExistingAccounts={accounts.length > 0 && Boolean(activeAccount)}
          onCancelIfAlreadyHasAccount={() => setForceAuthGate(false)}
          onAuthenticated={(next) => {
            setAccounts(next);
            setForceAuthGate(false);
          }}
        />
      ) : (
        <main className="flex-1 min-h-0 relative bg-[#09090B] flex flex-col overflow-hidden">
          {errorBanner && (
            <div className="shrink-0 z-30 flex items-center justify-between gap-3 border-b border-rose-500/30 bg-rose-950/70 px-6 py-2.5 text-xs text-rose-200">
              <span className="truncate">{errorBanner}</span>
              <div className="shrink-0 flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const payload = [`Erro: ${errorBanner}`, ...recentLogsRef.current].join('\n');
                    await api.copyToClipboard(payload);
                    setCopiedDiag(true);
                    setTimeout(() => setCopiedDiag(false), 2000);
                  }}
                  className="tk-press px-2.5 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/25 text-[11px] font-medium text-rose-100 cursor-pointer"
                >
                  {copiedDiag ? 'Copiado!' : 'Copiar diagnóstico'}
                </button>
                <button
                  onClick={() => setErrorBanner('')}
                  className="tk-press p-1 rounded text-rose-300 hover:text-white cursor-pointer"
                  aria-label="Fechar erro"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Full-bleed Home Stage */}
          <div className={section === 'inicio' ? 'flex-1 min-h-0 flex flex-col' : 'hidden'}>
            <section className="relative flex-1 min-h-0 overflow-hidden flex items-end">
              <img
                src={heroBg}
                alt="Tenkaichi"
                className="absolute inset-0 w-full h-full object-cover object-center select-none pointer-events-none"
              />
              {/* Clean directional scrims for effortless text legibility */}
              <div className="absolute inset-0 bg-gradient-to-r from-[#09090B]/92 via-[#09090B]/50 via-45% to-transparent pointer-events-none" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#09090B] via-[#09090B]/20 via-28% to-transparent pointer-events-none" />

              {/* Minimal Server Status Chip */}
              <button
                type="button"
                title="Atualizar status do servidor"
                onClick={async () => {
                  if (pinging) return;
                  playScouterScan();
                  setPinging(true);
                  try {
                    setServerStatus(await api.pingServer());
                  } finally {
                    setPinging(false);
                  }
                }}
                className="tk-press absolute top-6 right-8 z-10 inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#09090B]/70 hover:bg-[#111114]/90 backdrop-blur-sm px-3 py-1 text-xs cursor-pointer"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    pinging
                      ? 'bg-amber-400 animate-pulse'
                      : serverStatus.online
                      ? 'bg-emerald-400'
                      : 'bg-rose-400'
                  }`}
                />
                <span className={serverStatus.online ? 'text-zinc-100 font-medium' : 'text-rose-300 font-medium'}>
                  {pinging ? 'Verificando...' : serverStatus.online ? 'Online' : 'Offline'}
                </span>
                <span className="text-zinc-600">·</span>
                <span className="font-mono-data text-[11px] text-zinc-400">{config.minecraftVersion}</span>
              </button>

              {/* Hero Content Block */}
              <div className="relative z-10 px-12 pb-12 max-w-xl space-y-5">
                <div className="space-y-3">
                  <h1 className="font-display-tenkaichi text-7xl font-bold uppercase tracking-tight leading-[0.88] text-white">
                    Tenkaichi
                  </h1>
                  <p className="text-[15px] text-zinc-300 leading-relaxed max-w-[40ch]">
                    Não é apenas um launcher. É sua entrada para um universo além do comum
                  </p>
                </div>

                {isBusyLaunching && (
                  <div className="space-y-1.5 max-w-xs">
                    <div className="flex items-center justify-between text-xs text-zinc-300">
                      <span className="truncate pr-2">{launchState.message}</span>
                      {launchState.percent !== undefined && (
                        <span className="font-mono-data text-amber-400">{launchState.percent}%</span>
                      )}
                    </div>
                    <div className="h-1 w-full rounded-full bg-white/15 overflow-hidden">
                      <div
                        className="h-full bg-amber-400 transition-[width] duration-200 ease-out"
                        style={{ width: `${launchState.percent ?? 35}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    onClick={handlePlayClick}
                    disabled={isBusyLaunching || isRunning}
                    className={`inline-flex items-center gap-2 rounded-md px-6 py-2.5 text-sm font-semibold tracking-tight cursor-pointer disabled:opacity-75 disabled:cursor-default ${
                      isRunning ? 'bg-emerald-600 text-white' : 'tk-btn-primary'
                    }`}
                  >
                    <Rocket className="w-4 h-4" />
                    <span>
                      {isRunning
                        ? 'Jogo Aberto'
                        : isBusyLaunching
                        ? 'Preparando...'
                        : !accountsLoaded || activeAccount
                        ? 'Jogar Agora'
                        : 'Entrar e Jogar'}
                    </span>
                  </button>

                  {isRunning && (
                    <button
                      type="button"
                      onClick={() => void api.stopGame()}
                      className="tk-press inline-flex items-center gap-2 rounded-md px-4 py-2.5 border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-sm font-medium text-rose-200 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>Parar</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void api.openExternal(config.links.store)}
                    className="tk-btn-secondary inline-flex items-center gap-2 rounded-md px-4 py-2.5 text-sm font-medium cursor-pointer"
                  >
                    <ShoppingBag className="w-4 h-4 text-zinc-400" />
                    <span>Loja</span>
                    <ExternalLink className="w-3 h-3 text-zinc-500" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void api.openExternal(config.links.discord)}
                    className="tk-btn-secondary inline-flex items-center gap-2 rounded-md px-4 py-2.5 text-sm font-medium cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4 text-zinc-400" />
                    <span>Discord</span>
                    <ExternalLink className="w-3 h-3 text-zinc-500" />
                  </button>
                </div>
              </div>
            </section>

            {/* Minimal Docked Footer Bar */}
            <footer
              onMouseEnter={() => setNewsPaused(true)}
              onMouseLeave={() => setNewsPaused(false)}
              className="shrink-0 border-t border-white/[0.07] bg-[#0A0A0C] px-12 py-3 flex items-center justify-between gap-4"
            >
              <button
                onClick={() => setSection('noticias')}
                className="min-w-0 flex items-center gap-3 text-left group cursor-pointer"
              >
                <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/12 text-amber-400">
                  {featuredNews.badge}
                </span>
                <span className="text-xs font-medium text-zinc-300 group-hover:text-white truncate transition-colors duration-150">
                  {featuredNews.title}
                </span>
              </button>

              <div className="shrink-0 flex items-center gap-4 text-xs">
                {HERO_NEWS_SLIDES.length > 1 && (
                  <div className="hidden md:flex items-center gap-1.5">
                    {HERO_NEWS_SLIDES.map((slide, idx) => (
                      <button
                        key={slide.id}
                        type="button"
                        aria-label={`Notícia ${idx + 1}`}
                        onClick={() => setNewsIndex(idx)}
                        className={`h-1 rounded-full transition-[width,background-color] duration-200 cursor-pointer ${
                          idx === newsIndex
                            ? 'w-5 bg-amber-400'
                            : 'w-1.5 bg-zinc-700 hover:bg-zinc-500'
                        }`}
                      />
                    ))}
                  </div>
                )}
                {updateStatus.phase === 'downloaded' ? (
                  <button
                    type="button"
                    onClick={() => void api.installUpdate()}
                    className="tk-btn-primary rounded-md px-3 py-1 text-[11px] font-semibold cursor-pointer"
                  >
                    {updateStatus.message || `Atualizar${updateStatus.version ? ` v${updateStatus.version}` : ''}`}
                  </button>
                ) : updateStatus.phase === 'downloading' ? (
                  <span className="font-mono-data text-[11px] text-amber-400">
                    {updateStatus.message || `Baixando atualização · ${updateStatus.percent ?? 0}%`}
                  </span>
                ) : (
                  <div className="hidden sm:flex items-center gap-1.5 text-zinc-400">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Auto-Login</span>
                  </div>
                )}
                <button
                  onClick={() => setSection('noticias')}
                  className="text-amber-400 hover:text-amber-300 font-medium transition-colors duration-150 cursor-pointer"
                >
                  Novidades →
                </button>
              </div>
            </footer>
          </div>

          {section !== 'inicio' && (
            <div key={section} className="tk-stage-enter flex-1 min-h-0 overflow-y-auto px-10 py-10">
              <Suspense fallback={<div className="py-6 text-center text-xs text-zinc-400">Carregando...</div>}>
                {section === 'configuracoes' ? (
                  <SettingsView updateStatus={updateStatus} appVersion={appVersion} />
                ) : section === 'conta' && activeAccount ? (
                  <AccountView
                    activeAccount={activeAccount}
                    onAccountDeleted={(next) => {
                      setAccounts(next);
                      setSection('inicio');
                      setForceAuthGate(true);
                    }}
                  />
                ) : section !== 'conta' ? (
                  <SecondaryView section={section} />
                ) : null}
              </Suspense>
            </div>
          )}
        </main>
      )}

      {updateStatus.phase === 'downloaded' && !updateModalDismissed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm px-4">
          <div className="w-full max-w-md rounded-xl border border-amber-500/40 bg-[#0d111b]/95 p-6 shadow-2xl shadow-black/60">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold text-white">Nova Atualização Disponível</h2>
              {updateStatus.version && (
                <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono-data text-[11px] font-semibold text-amber-300">
                  v{updateStatus.version}
                </span>
              )}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-zinc-300">
              Uma nova atualização do Tenkaichi está pronta para instalar. A host será reiniciada em pouco tempo — aproveite esse intervalo para atualizar o launcher e continuar jogando sem problemas.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setUpdateModalDismissed(true)}
                className="rounded-lg border border-zinc-700 bg-zinc-800/80 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-700/80 transition cursor-pointer"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={() => {
                  setUpdateModalDismissed(true);
                  void api.installUpdate();
                }}
                className="tk-btn-primary rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Atualizar Agora
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default App;
