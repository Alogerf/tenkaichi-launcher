import React, { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck, Trash2 } from 'lucide-react';
import type { AccountSecurityStatus, LauncherAccount } from '../../shared/types';
import { getTenkaichiApi } from '../lib/webFallbackApi';

interface AccountViewProps {
  activeAccount: LauncherAccount;
  onAccountDeleted: (nextAccounts: LauncherAccount[]) => void;
}

export const AccountView: React.FC<AccountViewProps> = ({ activeAccount, onAccountDeleted }) => {
  const api = getTenkaichiApi();
  const [status, setStatus] = useState<AccountSecurityStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Email change 2-step state
  const [emailStep, setEmailStep] = useState<'form' | 'code'>('form');
  const [newEmail, setNewEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);

  // 2FA toggle state
  const [twoFaPassword, setTwoFaPassword] = useState('');
  const [twoFaBusy, setTwoFaBusy] = useState(false);
  const [showPwd, setShowPwd] = useState(false);

  // Change password state
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmNewPwd, setConfirmNewPwd] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);

  // Delete account state
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmNick, setConfirmNick] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteAck, setDeleteAck] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    void api
      .getAccountSecurityStatus()
      .then((res) => {
        if (!cancelled) setStatus(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Não foi possível carregar os dados da conta.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, activeAccount.id]);

  const inputBase =
    'w-full rounded-md border border-white/[0.1] bg-[#09090B] py-2 text-xs text-zinc-100 placeholder-zinc-500 transition-[background-color,border-color] duration-150 focus:border-amber-400/70 focus:outline-none';

  const handleRequestEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setEmailBusy(true);
    try {
      await api.requestEmailChange(emailPassword, newEmail);
      setEmailStep('code');
      setSuccess('Código de 6 dígitos enviado para o novo e-mail.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao enviar código.');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleConfirmEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!/^\d{6}$/.test(emailCode)) {
      setError('Digite exatamente 6 números.');
      return;
    }
    setEmailBusy(true);
    try {
      const res = await api.confirmEmailChange(emailPassword, newEmail, emailCode);
      setStatus((prev) => ({
        hasEmail: true,
        maskedEmail: res.maskedEmail,
        twoFactorEnabled: prev?.twoFactorEnabled ?? false,
      }));
      setEmailStep('form');
      setEmailCode('');
      setEmailPassword('');
      setNewEmail('');
      setSuccess('E-mail atualizado com sucesso.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código inválido ou expirado.');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleToggle2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!status) return;
    setError('');
    setSuccess('');
    setTwoFaBusy(true);
    try {
      const target = !status.twoFactorEnabled;
      const res = await api.toggleTwoFactor(twoFaPassword, target);
      setStatus({ ...status, twoFactorEnabled: res.twoFactorEnabled });
      setTwoFaPassword('');
      setSuccess(
        res.twoFactorEnabled
          ? 'Verificação em 2 fatores (2FA) ativada.'
          : 'Verificação em 2 fatores (2FA) desativada.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível atualizar o 2FA.');
    } finally {
      setTwoFaBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (newPwd.length < 6 || newPwd.length > 72) {
      setError('A nova senha deve ter entre 6 e 72 caracteres.');
      return;
    }
    if (newPwd !== confirmNewPwd) {
      setError('A confirmação da nova senha não coincide.');
      return;
    }
    if (newPwd === currentPwd) {
      setError('A nova senha deve ser diferente da senha atual.');
      return;
    }
    setPwdBusy(true);
    try {
      await api.changePassword(currentPwd, newPwd);
      setCurrentPwd('');
      setNewPwd('');
      setConfirmNewPwd('');
      setSuccess('Senha alterada com sucesso.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível alterar a senha.');
    } finally {
      setPwdBusy(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (confirmNick.trim().toLowerCase() !== activeAccount.username.toLowerCase()) {
      setError('Confirme digitando exatamente o seu nick.');
      return;
    }
    if (!deleteAck) {
      setError('Marque a confirmação de exclusão permanente.');
      return;
    }
    setDeleteBusy(true);
    try {
      const next = await api.deleteAccount(deletePassword, confirmNick.trim());
      onAccountDeleted(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível deletar a conta.');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="pb-5 border-b border-white/[0.08]">
        <h1 className="font-display-tenkaichi text-2xl font-bold text-white">Conta &amp; Segurança</h1>
        <p className="text-xs text-zinc-400 mt-1">
          E-mail, senha, verificação em 2 fatores e exclusão da conta de{' '}
          <span className="text-zinc-200 font-medium">{activeAccount.username}</span>.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-rose-500/35 bg-rose-950/50 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {success && (
        <div className="rounded-md border border-emerald-500/35 bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-200 inline-flex items-center gap-2 w-full">
          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {loading ? (
        <div className="py-6 text-xs text-zinc-400">Carregando dados da conta...</div>
      ) : (
        <div className="divide-y divide-white/[0.07]">
          {/* Section 1: E-mail vinculado / Alterar Gmail */}
          <section className="py-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-medium text-zinc-100">
                  <Mail className="w-4 h-4 text-amber-400" />
                  <span>E-mail da conta</span>
                </div>
                <p className="text-xs text-zinc-400">
                  {status?.hasEmail && status.maskedEmail
                    ? `Vinculado: ${status.maskedEmail}`
                    : 'Nenhum e-mail vinculado ainda.'}
                </p>
              </div>
              <span
                className={`shrink-0 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded ${
                  status?.hasEmail
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-amber-500/15 text-amber-400'
                }`}
              >
                {status?.hasEmail ? 'Vinculado' : 'Pendente'}
              </span>
            </div>

            {emailStep === 'form' ? (
              <form onSubmit={handleRequestEmailChange} className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="relative">
                  <Mail className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
                  <input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder={status?.hasEmail ? 'Novo e-mail (Gmail)' : 'Seu e-mail (Gmail)'}
                    required
                    className={`${inputBase} pl-9 pr-3`}
                  />
                </div>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
                  <input
                    type={showPwd ? 'text' : 'password'}
                    value={emailPassword}
                    onChange={(e) => setEmailPassword(e.target.value)}
                    placeholder="Senha atual"
                    required
                    className={`${inputBase} pl-9 pr-9`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    aria-label={showPwd ? 'Ocultar senha' : 'Mostrar senha'}
                    className="absolute right-2.5 top-2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  >
                    {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={emailBusy}
                    className="tk-btn-primary rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-60 cursor-pointer"
                  >
                    {emailBusy
                      ? 'Enviando código...'
                      : status?.hasEmail
                      ? 'Enviar código para novo e-mail'
                      : 'Vincular e-mail'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleConfirmEmailChange} className="space-y-3 pt-1">
                <p className="text-xs text-zinc-400">
                  Digite o código de 6 dígitos enviado para{' '}
                  <span className="text-zinc-200 font-medium">{newEmail}</span>:
                </p>
                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={emailCode}
                    onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    maxLength={6}
                    required
                    className={`${inputBase} font-mono-data text-center text-sm tracking-[0.4em] text-amber-400 sm:w-44`}
                  />
                  <button
                    type="submit"
                    disabled={emailBusy || emailCode.length !== 6}
                    className="tk-btn-primary rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-60 cursor-pointer"
                  >
                    {emailBusy ? 'Confirmando...' : 'Confirmar e-mail'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEmailStep('form');
                      setEmailCode('');
                      setError('');
                    }}
                    className="tk-btn-secondary rounded-md px-3 py-2 text-xs font-medium cursor-pointer"
                  >
                    Voltar
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Section 2: 2FA */}
          <section className="py-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-medium text-zinc-100">
                  <ShieldCheck className="w-4 h-4 text-amber-400" />
                  <span>Verificação em 2 fatores (2FA)</span>
                </div>
                <p className="text-xs text-zinc-400 max-w-[54ch]">
                  Quando ativado, todo novo login exigirá um código de 6 dígitos enviado para o seu
                  e-mail vinculado.
                </p>
              </div>
              <span
                className={`shrink-0 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded ${
                  status?.twoFactorEnabled
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {status?.twoFactorEnabled ? 'Ativado' : 'Desativado'}
              </span>
            </div>

            <form onSubmit={handleToggle2FA} className="flex flex-col sm:flex-row gap-3 pt-1">
              <div className="relative flex-1">
                <Lock className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
                <input
                  type={showPwd ? 'text' : 'password'}
                  value={twoFaPassword}
                  onChange={(e) => setTwoFaPassword(e.target.value)}
                  placeholder="Confirme sua senha atual"
                  required
                  className={`${inputBase} pl-9 pr-3`}
                />
              </div>
              <button
                type="submit"
                disabled={twoFaBusy || (!status?.hasEmail && !status?.twoFactorEnabled)}
                className={`rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer ${
                  status?.twoFactorEnabled
                    ? 'tk-press border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200'
                    : 'tk-btn-primary'
                }`}
              >
                {twoFaBusy
                  ? 'Atualizando...'
                  : status?.twoFactorEnabled
                  ? 'Desativar 2FA'
                  : 'Ativar 2FA'}
              </button>
            </form>
            {!status?.hasEmail && !status?.twoFactorEnabled && (
              <p className="text-[11px] text-amber-400">
                Vincule um e-mail acima antes de ativar o 2FA.
              </p>
            )}
          </section>

          {/* Section 3: Alterar senha */}
          <section className="py-6 space-y-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-medium text-zinc-100">
                <KeyRound className="w-4 h-4 text-amber-400" />
                <span>Alterar senha</span>
              </div>
              <p className="text-xs text-zinc-400">
                Atualize a senha da sua conta (mínimo de 6 caracteres).
              </p>
            </div>

            <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="relative sm:col-span-2">
                <Lock className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
                <input
                  type={showPwd ? 'text' : 'password'}
                  value={currentPwd}
                  onChange={(e) => setCurrentPwd(e.target.value)}
                  placeholder="Senha atual"
                  required
                  className={`${inputBase} pl-9 pr-9`}
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute right-2.5 top-2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                >
                  {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
                <input
                  type={showPwd ? 'text' : 'password'}
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  placeholder="Nova senha"
                  minLength={6}
                  maxLength={72}
                  required
                  className={`${inputBase} pl-9 pr-3`}
                />
              </div>
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
                <input
                  type={showPwd ? 'text' : 'password'}
                  value={confirmNewPwd}
                  onChange={(e) => setConfirmNewPwd(e.target.value)}
                  placeholder="Confirmar nova senha"
                  minLength={6}
                  maxLength={72}
                  required
                  className={`${inputBase} pl-9 pr-3`}
                />
              </div>
              <div className="sm:col-span-2 flex justify-end">
                <button
                  type="submit"
                  disabled={pwdBusy}
                  className="tk-btn-primary rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-60 cursor-pointer"
                >
                  {pwdBusy ? 'Alterando...' : 'Atualizar senha'}
                </button>
              </div>
            </form>
          </section>

          {/* Section 4: Zona de Perigo — Deletar conta */}
          <section className="py-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-medium text-rose-300">
                  <Trash2 className="w-4 h-4 text-rose-400" />
                  <span>Deletar conta</span>
                </div>
                <p className="text-xs text-zinc-400 max-w-[56ch]">
                  Remove permanentemente sua conta, e-mail e dados de segurança do banco de dados.
                  Esta ação não pode ser desfeita.
                </p>
              </div>
              {!deleteOpen && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteOpen(true);
                    setError('');
                    setSuccess('');
                  }}
                  className="tk-press shrink-0 rounded-md border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 px-3.5 py-2 text-xs font-semibold text-rose-200 cursor-pointer"
                >
                  Deletar minha conta
                </button>
              )}
            </div>

            {deleteOpen && (
              <form
                onSubmit={handleDeleteAccount}
                className="rounded-md border border-rose-500/35 bg-rose-950/30 p-4 space-y-3"
              >
                <p className="text-xs text-rose-200">
                  Para confirmar, digite <span className="font-mono-data font-semibold text-white">{activeAccount.username}</span> e
                  sua senha atual. Todos os dados da conta serão apagados permanentemente.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={confirmNick}
                    onChange={(e) => setConfirmNick(e.target.value)}
                    placeholder={`Digite ${activeAccount.username}`}
                    required
                    className={`${inputBase} px-3`}
                  />
                  <div className="relative">
                    <Lock className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
                    <input
                      type={showPwd ? 'text' : 'password'}
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      placeholder="Senha atual"
                      required
                      className={`${inputBase} pl-9 pr-3`}
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-rose-100/90 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={deleteAck}
                    onChange={(e) => setDeleteAck(e.target.checked)}
                    className="accent-rose-500"
                  />
                  <span>Entendo que esta ação é permanente e irreversível.</span>
                </label>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteOpen(false);
                      setConfirmNick('');
                      setDeletePassword('');
                      setDeleteAck(false);
                    }}
                    className="tk-btn-secondary rounded-md px-3 py-2 text-xs font-medium cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={
                      deleteBusy ||
                      !deleteAck ||
                      confirmNick.trim().toLowerCase() !== activeAccount.username.toLowerCase() ||
                      !deletePassword
                    }
                    className="tk-press rounded-md border border-rose-500/60 bg-rose-600 hover:bg-rose-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                  >
                    {deleteBusy ? 'Deletando...' : 'Confirmar exclusão permanente'}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
