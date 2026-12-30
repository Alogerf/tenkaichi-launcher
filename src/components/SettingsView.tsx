import React, { useEffect, useState } from 'react';
import { Check, RefreshCw, RotateCcw, Save } from 'lucide-react';
import type { LauncherSettings, UpdateStatusEvent } from '../../shared/types';
import { getTenkaichiApi } from '../lib/webFallbackApi';

export const SettingsView: React.FC<{
  updateStatus?: UpdateStatusEvent;
  appVersion?: string;
}> = ({ updateStatus, appVersion = '1.0.0' }) => {
  const api = getTenkaichiApi();
  const [settings, setSettings] = useState<LauncherSettings | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [updateMsg, setUpdateMsg] = useState('');
  const [checking, setChecking] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    void api.getSettings().then(setSettings);
  }, [api]);

  if (!settings) {
    return <div className="py-6 text-xs text-zinc-400">Carregando...</div>;
  }

  const handleSave = async () => {
    const updated = await api.saveSettings(settings);
    setSettings(updated);
    setStatusMsg('Salvo');
    setTimeout(() => setStatusMsg(''), 2500);
  };

  const handleReset = async () => {
    setConfirmReset(false);
    setSettings(await api.resetSettings());
    setStatusMsg('Configurações resetadas');
    setTimeout(() => setStatusMsg(''), 2500);
  };

  const handleCheckUpdates = async () => {
    setUpdateMsg('');
    setChecking(true);
    try {
      const res = await api.checkForUpdates();
      if (res.message) setUpdateMsg(res.message);
    } catch {
      setUpdateMsg('Não foi possível verificar atualizações agora.');
    } finally {
      setChecking(false);
    }
  };

  const resolutions = [
    { label: '1280 × 720 (HD)', w: 1280, h: 720 },
    { label: '1600 × 900 (HD+)', w: 1600, h: 900 },
    { label: '1920 × 1080 (Full HD)', w: 1920, h: 1080 },
  ];
  const currentRes = `${settings.windowWidth}x${settings.windowHeight}`;

  const effectiveUpdateText =
    updateStatus?.message || updateMsg || `Versão atual: v${appVersion}`;

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
        <div>
          <h1 className="font-display-tenkaichi text-2xl font-bold text-white">Configurações</h1>
          <p className="text-xs text-zinc-400 mt-1">Memória, tela e atualizações do launcher.</p>
        </div>
        <div className="flex items-center gap-3">
          {statusMsg && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
              <Check className="w-3.5 h-3.5" />
              {statusMsg}
            </span>
          )}
          <button
            onClick={handleSave}
            className="tk-btn-primary inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Salvar
          </button>
        </div>
      </div>

      <div className="divide-y divide-white/[0.07]">
        {/* RAM */}
        <div className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1 max-w-xs">
            <div className="text-sm font-medium text-zinc-100">Memória RAM</div>
            <p className="text-xs text-zinc-400">Quantidade máxima alocada ao cliente.</p>
          </div>
          <div className="w-full sm:w-72 space-y-2">
            <div className="flex justify-end">
              <span className="font-mono-data text-sm font-medium text-amber-400">
                {(settings.memoryMb / 1024).toFixed(1)} GB
              </span>
            </div>
            <input
              type="range"
              min={1536}
              max={16384}
              step={512}
              value={settings.memoryMb}
              onChange={(e) => setSettings({ ...settings, memoryMb: Number(e.target.value) })}
              className="w-full accent-amber-500 cursor-pointer"
            />
            <div className="flex justify-between font-mono-data text-[10px] text-zinc-500">
              <span>1.5 GB</span>
              <span>8 GB</span>
              <span>16 GB</span>
            </div>
          </div>
        </div>

        {/* Resolution */}
        <div className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1 max-w-xs">
            <div className="text-sm font-medium text-zinc-100">Resolução</div>
            <p className="text-xs text-zinc-400">Tamanho inicial da janela do jogo.</p>
          </div>
          <select
            value={currentRes}
            onChange={(e) => {
              const [w, h] = e.target.value.split('x').map(Number);
              setSettings({ ...settings, windowWidth: w || 1280, windowHeight: h || 720 });
            }}
            className="w-full sm:w-72 rounded-md border border-white/[0.1] bg-[#111114] px-3 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
          >
            {resolutions.map((r) => (
              <option key={r.label} value={`${r.w}x${r.h}`}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        {/* Auto-connect */}
        <div className="py-6 flex items-center justify-between gap-6">
          <div className="space-y-1 max-w-xs">
            <div className="text-sm font-medium text-zinc-100">Conexão automática</div>
            <p className="text-xs text-zinc-400">Entrar direto no servidor ao iniciar o jogo.</p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoConnectServer}
              onChange={(e) => setSettings({ ...settings, autoConnectServer: e.target.checked })}
              className="sr-only peer"
            />
            <div className="w-10 h-5 rounded-full bg-zinc-800 border border-white/[0.1] peer-checked:bg-amber-500 transition-colors duration-150 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-zinc-200 peer-checked:after:bg-[#09090B] after:rounded-full after:h-4 after:w-4 after:transition-transform after:duration-150 peer-checked:after:translate-x-5" />
          </label>
        </div>

        {/* Auto-update */}
        <div className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-xs">
            <div className="text-sm font-medium text-zinc-100">Atualizações</div>
            <p className="text-xs text-zinc-400">{effectiveUpdateText}</p>
          </div>
          {updateStatus?.phase === 'downloaded' ? (
            <button
              type="button"
              onClick={() => void api.installUpdate()}
              className="tk-btn-primary inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Atualizar e reiniciar</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={checking || updateStatus?.phase === 'checking' || updateStatus?.phase === 'downloading'}
              onClick={() => void handleCheckUpdates()}
              className="tk-btn-secondary inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-medium disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  checking || updateStatus?.phase === 'checking' ? 'animate-spin' : ''
                }`}
              />
              <span>
                {updateStatus?.phase === 'downloading'
                  ? `Baixando ${updateStatus.percent ?? 0}%`
                  : checking || updateStatus?.phase === 'checking'
                  ? 'Verificando...'
                  : 'Verificar atualizações'}
              </span>
            </button>
          )}
        </div>

        {/* Reset */}
        <div className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-xs">
            <div className="text-sm font-medium text-zinc-100">Resetar configurações</div>
            <p className="text-xs text-zinc-400">
              {confirmReset
                ? 'Tem certeza? Memória, tela e conexão voltam ao padrão.'
                : 'Volta tudo ao padrão. Suas contas e os mods não são apagados.'}
            </p>
          </div>
          {confirmReset ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="tk-btn-secondary rounded-md px-4 py-2 text-xs font-medium cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleReset()}
                className="tk-btn-primary rounded-md px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Sim, resetar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="tk-btn-secondary inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-medium cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Resetar configurações</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
