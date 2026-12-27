import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from 'lucide-react';
import appIcon from '../assets/app-icon.png';
import heroBg from '../assets/hero-bg.png';
import type { DeviceCodePrompt, LauncherAccount } from '../../shared/types';
import { getTenkaichiApi } from '../lib/webFallbackApi';

interface AuthGateScreenProps {
  onAuthenticated: (accounts: LauncherAccount[]) => void;
  onCancelIfAlreadyHasAccount?: () => void;
  hasExistingAccounts: boolean;
}

type AuthTab = 'register' | 'login' | '2fa' | 'reset' | 'link-email' | 'microsoft';

function passwordStrength(pwd: string): { label: string; score: number; color: string } {
  if (!pwd) return { label: '', score: 0, color: 'bg-zinc-700' };
  let score = 0;
  if (pwd.length >= 6) score += 1;
  if (/[a-zA-Z]/.test(pwd) && /[0-9]/.test(pwd)) score += 1;
  if (pwd.length >= 10 || /[^a-zA-Z0-9]/.test(pwd)) score += 1;

  if (score <= 1) return { label: 'Fraca (mín. 6 caracteres)', score: 1, color: 'bg-rose-500' };
  if (score === 2) return { label: 'Boa', score: 2, color: 'bg-amber-400' };
  return { label: 'Forte', score: 3, color: 'bg-emerald-400' };
}

export const AuthGateScreen: React.FC<AuthGateScreenProps> = ({
  onAuthenticated,
  onCancelIfAlreadyHasAccount,
  hasExistingAccounts,
}) => {
  const api = getTenkaichiApi();
  const [tab, setTab] = useState<AuthTab>('register');
  const [showPassword, setShowPassword] = useState(false);

  // Register
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');

  // Login
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Email OTP Password Reset (2-step)
  const [resetStep, setResetStep] = useState<'email' | 'code'>('email');
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resetNotice, setResetNotice] = useState('');

  // Link email to existing account (created before email support)
  const [linkUsername, setLinkUsername] = useState('');
  const [linkPassword, setLinkPassword] = useState('');
  const [linkEmail, setLinkEmail] = useState('');
  const [pendingPromptSkip, setPendingPromptSkip] = useState(false);

  // Login 2FA challenge state
  const [twoFaChallengeId, setTwoFaChallengeId] = useState('');
  const [twoFaMaskedEmail, setTwoFaMaskedEmail] = useState('');
  const [twoFaCode, setTwoFaCode] = useState('');

  // Microsoft
  const [devicePrompt, setDevicePrompt] = useState<DeviceCodePrompt | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const strength = passwordStrength(tab === 'reset' ? newPassword : regPassword);

  const finishAuth = async () => {
    const next = await api.listAccounts();
    onAuthenticated(next);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (regPassword !== regConfirm) {
      setError('As senhas não coincidem.');
      return;
    }
    setBusy(true);
    try {
      await api.registerLocalAccount(regUsername, regPassword, regEmail);
      await finishAuth();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao criar conta.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const account = await api.loginLocalAccount(loginUsername, loginPassword);
      if (account.requires2fa && account.challengeId) {
        setTwoFaChallengeId(account.challengeId);
        setTwoFaMaskedEmail(account.maskedEmail || '***');
        setTwoFaCode('');
        setTab('2fa');
        return;
      }
      if (account.hasEmail === false) {
        setLinkUsername(loginUsername.trim());
        setLinkPassword(loginPassword);
        setLinkEmail('');
        setPendingPromptSkip(true);
        setTab('link-email');
        return;
      }
      await finishAuth();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao entrar.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(twoFaCode)) {
      setError('Digite exatamente 6 números.');
      return;
    }
    setBusy(true);
    try {
      await api.verifyTwoFactorLogin(twoFaChallengeId, loginUsername, loginPassword, twoFaCode);
      await finishAuth();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código inválido ou expirado.');
    } finally {
      setBusy(false);
    }
  };

  const handleLinkEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.linkAccountEmail(linkUsername, linkPassword, linkEmail);
      await finishAuth();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível vincular o e-mail.');
    } finally {
      setBusy(false);
    }
  };

  const [resendIn, setResendIn] = useState(0);
  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const handleSendResetCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setResetNotice('');
    setBusy(true);
    try {
      const res = await api.requestPasswordResetCode(resetEmail);
      setResetNotice(res.message);
      setResetStep('code');
      setResendIn(60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar o código.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmNewPassword) {
      setError('As novas senhas não coincidem.');
      return;
    }
    setBusy(true);
    try {
      await api.confirmPasswordResetCode(resetEmail, resetCode, newPassword);
      await finishAuth();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código inválido ou expirado.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartMicrosoft = async () => {
    setError('');
    setBusy(true);
    try {
      const prompt = await api.startMicrosoftLogin();
      setDevicePrompt(prompt);
      await api.copyToClipboard(prompt.userCode);
      setCopiedCode(true);
      await api.openExternal(prompt.verificationUri);
      await api.pollMicrosoftLogin(prompt.deviceCode, prompt.interval);
      setDevicePrompt(null);
      await finishAuth();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro na autenticação Microsoft.');
      setDevicePrompt(null);
    } finally {
      setBusy(false);
    }
  };

  const inputBase =
    'w-full rounded-xl border border-white/[0.1] bg-white/[0.035] py-2 text-[13px] text-zinc-100 placeholder-zinc-500 transition-[background-color,border-color] duration-150 focus:border-amber-400/70 focus:bg-white/[0.055] focus:outline-none';
  const inputIcon = `${inputBase} pl-10 pr-3.5`;
  const inputPwd = `${inputBase} pl-10 pr-10`;
  const inputPlain = `${inputBase} px-3.5`;

  const heading =
    tab === 'register'
      ? 'Criar conta'
      : tab === 'login'
      ? 'Bem-vindo de volta'
      : tab === '2fa'
      ? 'Verificação em 2 fatores'
      : tab === 'reset'
      ? 'Recuperar senha'
      : tab === 'link-email'
      ? 'Vincular e-mail'
      : 'Conta Microsoft';

  const subtitle =
    tab === 'register'
      ? 'Crie sua conta oficial para jogar no Tenkaichi.'
      : tab === 'login'
      ? 'Entre com seu nick e senha.'
      : tab === '2fa'
      ? `Enviamos um código de 6 dígitos para ${twoFaMaskedEmail}.`
      : tab === 'reset'
      ? resetStep === 'email'
        ? 'Enviaremos um código de 6 dígitos para o seu e-mail.'
        : 'Digite o código recebido e defina sua nova senha.'
      : tab === 'link-email'
      ? pendingPromptSkip
        ? `Adicione um Gmail à conta ${linkUsername} para recuperação de senha.`
        : 'Para contas já existentes sem e-mail vinculado.'
      : 'Autenticação oficial para Minecraft Original.';

  const switchTab = (next: AuthTab) => {
    setTab(next);
    setError('');
    setResetNotice('');
    setShowPassword(false);
    if (next === 'reset') {
      setResetStep('email');
      setResetCode('');
    }
    if (next !== 'link-email') {
      setPendingPromptSkip(false);
    }
  };

  return (
    <div className="relative flex-1 min-h-0 flex justify-center px-6 py-5 overflow-y-auto bg-[#09090B]">
      {/* Full-bleed atmospheric backdrop */}
      <img
        src={heroBg}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover object-center opacity-40 pointer-events-none select-none"
      />
      <div className="absolute inset-0 bg-[#09090B]/65 pointer-events-none" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(245,158,11,0.08),transparent_52%)] pointer-events-none" />

      {/* Smoked-obsidian floating auth card */}
      <div className="tk-stage-enter relative z-10 my-auto w-full max-w-[420px] rounded-2xl border border-white/[0.1] bg-[#0D0D10]/85 backdrop-blur-xl shadow-[0_28px_80px_-20px_rgba(0,0,0,0.85)] overflow-hidden">
        {/* Specular 1px top-edge rim */}
        <div className="h-px w-full bg-gradient-to-r from-transparent via-amber-400/45 to-transparent" />

        <div className="px-6 py-5 space-y-3.5">
          {hasExistingAccounts && onCancelIfAlreadyHasAccount && (
            <button
              type="button"
              onClick={onCancelIfAlreadyHasAccount}
              className="tk-press inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar</span>
            </button>
          )}

          {/* Top-weighted brand medallion & heading */}
          <div className="flex flex-col items-center text-center space-y-1.5">
            <div className="w-9 h-9 rounded-xl border border-white/[0.12] bg-white/[0.04] p-1 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.8)]">
              <img
                src={appIcon}
                alt="Tenkaichi"
                className="w-full h-full rounded-lg object-cover"
              />
            </div>
            <div className="space-y-0.5">
              <h1 className="font-display-tenkaichi text-xl font-bold tracking-tight text-white">
                {heading}
              </h1>
              <p className="text-xs text-zinc-400">{subtitle}</p>
            </div>
          </div>

          {(tab === 'register' || tab === 'login') && (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-white/[0.04] border border-white/[0.07]">
              {(
                [
                  { id: 'register', label: 'Criar Conta' },
                  { id: 'login', label: 'Entrar' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => switchTab(item.id)}
                  className={`tk-press py-1.5 rounded-full text-xs font-medium cursor-pointer ${
                    tab === item.id
                      ? 'bg-white/[0.11] text-white shadow-[0_1px_0_rgba(255,255,255,0.12)_inset]'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          {resetNotice && tab === 'reset' && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-200">
              {resetNotice}
            </div>
          )}

          <div key={`${tab}:${resetStep}`} className="tk-stage-enter space-y-4">
            {tab === 'register' && (
              <form onSubmit={handleRegister} className="space-y-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                    Nick do Minecraft
                  </label>
                  <div className="relative">
                    <User className="w-[15px] h-[15px] text-zinc-500 absolute left-3.5 top-2.5" />
                    <input
                      type="text"
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value)}
                      placeholder="Ex: GokuBR"
                      maxLength={16}
                      required
                      className={inputIcon}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                    E-mail (para recuperação de senha)
                  </label>
                  <div className="relative">
                    <Mail className="w-[15px] h-[15px] text-zinc-500 absolute left-3.5 top-2.5" />
                    <input
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="voce@gmail.com"
                      required
                      className={inputIcon}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                      Senha
                    </label>
                    <div className="relative">
                      <Lock className="w-[15px] h-[15px] text-zinc-500 absolute left-3.5 top-2.5" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Mínimo 6 caracteres"
                        required
                        className={inputPwd}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        className="tk-press absolute right-2.5 top-1.5 p-1 rounded-md text-zinc-500 hover:text-zinc-200 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                      Confirmar senha
                    </label>
                    <div className="relative">
                      <KeyRound className="w-[15px] h-[15px] text-zinc-500 absolute left-3.5 top-2.5" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={regConfirm}
                        onChange={(e) => setRegConfirm(e.target.value)}
                        placeholder="Repita a senha"
                        required
                        className={inputIcon}
                      />
                    </div>
                  </div>
                </div>

                {regPassword && (
                  <div className="space-y-1">
                    <div className="grid grid-cols-3 gap-1 h-1">
                      {[1, 2, 3].map((step) => (
                        <div
                          key={step}
                          className={`rounded-full transition-colors duration-150 ${
                            strength.score >= step ? strength.color : 'bg-white/10'
                          }`}
                        />
                      ))}
                    </div>
                    <div className="text-[11px] text-zinc-400">{strength.label}</div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="tk-btn-primary w-full rounded-xl py-2.5 mt-1 disabled:opacity-60 text-[13px] font-semibold cursor-pointer"
                >
                  {busy ? 'Criando conta...' : 'Criar Conta e Entrar'}
                </button>
              </form>
            )}

            {tab === 'login' && (
              <form onSubmit={handleLogin} className="space-y-3.5">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-400 mb-1.5">
                    Nick
                  </label>
                  <div className="relative">
                    <User className="w-[15px] h-[15px] text-zinc-500 absolute left-3.5 top-2.5" />
                    <input
                      type="text"
                      value={loginUsername}
                      onChange={(e) => setLoginUsername(e.target.value)}
                      placeholder="Seu nick"
                      required
                      className={inputIcon}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[11px] font-medium text-zinc-400">Senha</label>
                    <button
                      type="button"
                      onClick={() => switchTab('reset')}
                      className="text-[11px] text-amber-400 hover:text-amber-300 transition-colors duration-150 cursor-pointer"
                    >
                      Esqueci minha senha
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-[15px] h-[15px] text-zinc-500 absolute left-3.5 top-2.5" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Sua senha"
                      required
                      className={inputPwd}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      className="tk-press absolute right-2.5 top-1.5 p-1 rounded-md text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="tk-btn-primary w-full rounded-xl py-2.5 mt-1 disabled:opacity-60 text-[13px] font-semibold cursor-pointer"
                >
                  {busy ? 'Autenticando...' : 'Entrar no Launcher'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLinkUsername(loginUsername.trim());
                    setLinkPassword('');
                    setLinkEmail('');
                    setPendingPromptSkip(false);
                    switchTab('link-email');
                  }}
                  className="tk-press w-full py-1 text-[11px] text-zinc-400 hover:text-amber-300 transition-colors duration-150 cursor-pointer"
                >
                  Já tinha conta antes? Vincular Gmail
                </button>
              </form>
            )}

            {tab === 'link-email' && (
              <form onSubmit={handleLinkEmail} className="space-y-3">
                {!pendingPromptSkip && (
                  <>
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-400 mb-1.5">
                        Nick da conta existente
                      </label>
                      <div className="relative">
                        <User className="w-[15px] h-[15px] text-zinc-500 absolute left-3.5 top-2.5" />
                        <input
                          type="text"
                          value={linkUsername}
                          onChange={(e) => setLinkUsername(e.target.value)}
                          placeholder="Seu nick"
                          maxLength={16}
                          required
                          className={inputIcon}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-zinc-400 mb-1.5">
                        Senha atual
                      </label>
                      <div className="relative">
                        <Lock className="w-[15px] h-[15px] text-zinc-500 absolute left-3.5 top-2.5" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={linkPassword}
                          onChange={(e) => setLinkPassword(e.target.value)}
                          placeholder="Sua senha"
                          required
                          className={inputPwd}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                          className="tk-press absolute right-2.5 top-1.5 p-1 rounded-md text-zinc-500 hover:text-zinc-200 cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-[11px] font-medium text-zinc-400 mb-1.5">
                    Seu e-mail (Gmail)
                  </label>
                  <div className="relative">
                    <Mail className="w-[15px] h-[15px] text-zinc-500 absolute left-3.5 top-2.5" />
                    <input
                      type="email"
                      value={linkEmail}
                      onChange={(e) => setLinkEmail(e.target.value)}
                      placeholder="voce@gmail.com"
                      required
                      className={inputIcon}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="tk-btn-primary w-full rounded-xl py-2.5 mt-1 disabled:opacity-60 text-[13px] font-semibold cursor-pointer"
                >
                  {busy ? 'Vinculando...' : 'Vincular e-mail e entrar'}
                </button>

                {pendingPromptSkip ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void finishAuth()}
                    className="tk-press w-full py-1.5 text-xs text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Continuar sem e-mail por enquanto
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => switchTab('login')}
                    className="tk-press w-full py-1.5 text-xs text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Voltar ao login
                  </button>
                )}
              </form>
            )}

            {tab === '2fa' && (
              <form onSubmit={handleVerifyTwoFactor} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-400 mb-1.5">
                    Código de 6 dígitos
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={twoFaCode}
                    onChange={(e) => setTwoFaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    maxLength={6}
                    required
                    className={`${inputPlain} font-mono-data text-center text-base tracking-[0.4em] text-amber-400`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || twoFaCode.length !== 6}
                  className="tk-btn-primary w-full py-2.5 rounded-xl disabled:opacity-60 text-[13px] font-semibold cursor-pointer"
                >
                  {busy ? 'Validando...' : 'Confirmar e entrar'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTwoFaCode('');
                    setTwoFaChallengeId('');
                    switchTab('login');
                  }}
                  className="tk-press w-full py-1.5 text-xs text-zinc-400 hover:text-white cursor-pointer"
                >
                  Voltar ao login
                </button>
              </form>
            )}

            {tab === 'reset' && resetStep === 'email' && (
              <form onSubmit={handleSendResetCode} className="space-y-3.5">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-400 mb-1.5">
                    E-mail cadastrado
                  </label>
                  <div className="relative">
                    <Mail className="w-[15px] h-[15px] text-zinc-500 absolute left-3.5 top-2.5" />
                    <input
                      type="email"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="voce@gmail.com"
                      required
                      className={inputIcon}
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="tk-btn-primary w-full py-2.5 rounded-xl disabled:opacity-60 text-[13px] font-semibold cursor-pointer"
                >
                  {busy ? 'Enviando código...' : 'Enviar código'}
                </button>
                <button
                  type="button"
                  onClick={() => switchTab('login')}
                  className="tk-press w-full py-1.5 text-xs text-zinc-400 hover:text-white cursor-pointer"
                >
                  Voltar ao login
                </button>
              </form>
            )}

            {tab === 'reset' && resetStep === 'code' && (
              <form onSubmit={handleConfirmReset} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-400 mb-1.5">
                    Código de 6 dígitos
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    maxLength={6}
                    required
                    className={`${inputPlain} font-mono-data text-center text-base tracking-[0.4em] text-amber-400`}
                  />
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Nova senha (mín. 6 caracteres)"
                    required
                    className={`${inputBase} pl-3.5 pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    className="tk-press absolute right-2.5 top-1.5 p-1 rounded-md text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {newPassword && (
                  <div className="space-y-1">
                    <div className="grid grid-cols-3 gap-1 h-1">
                      {[1, 2, 3].map((step) => (
                        <div
                          key={step}
                          className={`rounded-full transition-colors duration-150 ${
                            strength.score >= step ? strength.color : 'bg-white/10'
                          }`}
                        />
                      ))}
                    </div>
                    <div className="text-[11px] text-zinc-400">{strength.label}</div>
                  </div>
                )}
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Confirmar nova senha"
                  required
                  className={inputPlain}
                />
                <button
                  type="submit"
                  disabled={busy || resetCode.length !== 6}
                  className="tk-btn-primary w-full py-2.5 rounded-xl disabled:opacity-60 text-[13px] font-semibold cursor-pointer"
                >
                  {busy ? 'Validando...' : 'Confirmar e entrar'}
                </button>
                <button
                  type="button"
                  onClick={handleSendResetCode}
                  disabled={busy || resendIn > 0}
                  className="w-full py-2 text-xs text-amber-400 disabled:text-zinc-500 cursor-pointer disabled:cursor-default"
                >
                  {resendIn > 0 ? `Reenviar código em ${resendIn}s` : 'Reenviar código'}
                </button>
                <div className="flex items-center justify-between pt-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setResetStep('email');
                      setError('');
                    }}
                    className="text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Trocar e-mail
                  </button>
                  <button
                    type="button"
                    onClick={() => switchTab('login')}
                    className="text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Voltar ao login
                  </button>
                </div>
              </form>
            )}

            {tab === 'microsoft' && (
              <div className="space-y-4">
                {!devicePrompt ? (
                  <>
                    <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 flex items-start gap-3">
                      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <p className="text-xs text-zinc-300 leading-relaxed">
                        Entre com sua conta Microsoft/Xbox Live para jogar com Minecraft Original e
                        auto-login no servidor.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleStartMicrosoft}
                      className="tk-press w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-[13px] font-semibold text-white cursor-pointer"
                    >
                      {busy ? 'Conectando...' : 'Entrar com Microsoft'}
                    </button>
                    <button
                      type="button"
                      onClick={() => switchTab('login')}
                      className="tk-press w-full py-1.5 text-xs text-zinc-400 hover:text-white cursor-pointer"
                    >
                      Voltar para conta local
                    </button>
                  </>
                ) : (
                  <div className="space-y-4 text-center">
                    <p className="text-xs text-zinc-400">
                      Cole o código abaixo no navegador da Microsoft:
                    </p>
                    <div className="flex items-center justify-center gap-1.5 flex-wrap">
                      {devicePrompt.userCode.split('').map((ch, idx) => (
                        <span
                          key={`${ch}-${idx}`}
                          className="font-mono-data inline-flex items-center justify-center w-8 h-10 rounded-lg border border-white/[0.12] bg-white/[0.04] text-base font-semibold text-amber-400"
                        >
                          {ch}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await api.copyToClipboard(devicePrompt.userCode);
                          setCopiedCode(true);
                        }}
                        className="tk-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium cursor-pointer"
                      >
                        {copiedCode ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-zinc-400" />
                        )}
                        <span>{copiedCode ? 'Copiado' : 'Copiar'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => api.openExternal(devicePrompt.verificationUri)}
                        className="tk-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Abrir Microsoft</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.cancelMicrosoftLogin();
                        setDevicePrompt(null);
                        setBusy(false);
                      }}
                      className="tk-press text-xs text-zinc-400 hover:text-white cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {(tab === 'register' || tab === 'login') && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-white/[0.08]" />
                <span className="text-[10px] uppercase tracking-widest text-zinc-500">ou</span>
                <div className="h-px flex-1 bg-white/[0.08]" />
              </div>
              <button
                type="button"
                onClick={() => switchTab('microsoft')}
                className="tk-press w-full inline-flex items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.03] hover:bg-white/[0.07] py-2 text-xs font-medium text-zinc-200 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Continuar com Microsoft (Original)</span>
              </button>
            </div>
          )}

          {/* Clean brand footer */}
          <div className="pt-2.5 border-t border-white/[0.06] flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
            <ShieldCheck className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <span>Autenticação protegida · Tenkaichi</span>
          </div>
        </div>
      </div>
    </div>
  );
};
