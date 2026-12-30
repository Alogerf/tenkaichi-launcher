import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  LaunchProgressEvent,
  LauncherSettings,
  StoredAccountRecord,
  TenkaichiConfig,
} from '../../shared/types';
import { refreshMinecraftAccount } from '../auth/microsoft';
import { detectForbiddenCheatProcess, startCheatProcessMonitor } from './antiCheatGuard';
import { resolveBundledPackDir, syncBundledPackAsync } from './bundledPackSync';
import {
  detectJavaInstallations,
  downloadAndInstallJava17,
  probeJavaBinary,
  type JavaProbeResult,
} from './javaManager';
import { createEphemeralLauncherSession } from './launcherBridge';
import { prepareMinecraftAndForge } from './minecraftDownloader';
import { syncRemoteModpack } from './modpackUpdater';

const DEFAULT_G1GC_FLAGS = [
  '-XX:+UnlockExperimentalVMOptions',
  '-XX:+UseG1GC',
  '-XX:G1NewSizePercent=30',
  '-XX:G1MaxNewSizePercent=40',
  '-XX:G1HeapRegionSize=8M',
  '-XX:G1ReservePercent=15',
  '-XX:MaxGCPauseMillis=100',
  '-XX:InitiatingHeapOccupancyPercent=20',
  '-XX:+DisableExplicitGC',
  '-XX:+ParallelRefProcEnabled',
  '-XX:+PerfDisableSharedMem',
  '-Dfml.ignoreInvalidMinecraftCertificates=true',
  '-Dfml.ignorePatchDiscrepancies=true',
];

export function parseJvmArgsString(raw: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        args.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) args.push(current);
  return args;
}

export function buildOptimizedJvmFlags(templatedJvm: string[], customJvmArgs = ''): string[] {
  // Só ajustes de memória/GC: -javaagent, -Dfml.* e argumentos do jogo trariam mods por fora do manifest.
  const customTokens = parseJvmArgsString(customJvmArgs).filter((arg) => /^-(XX:|Xm[snx]|Xss|D(?!fml\.|forge\.))/.test(arg));
  const combined = [...templatedJvm, ...customTokens];
  const hasExplicitGc = combined.some((arg) => /^-XX:\+Use.*GC$/i.test(arg));
  return hasExplicitGc ? combined : [...DEFAULT_G1GC_FLAGS, ...combined];
}

export class GameRunner {
  private activeChild: ChildProcess | null = null;
  private stopAntiCheatMonitor: (() => void) | null = null;
  private cachedJavaProbe: JavaProbeResult | null = null;
  private stopRequested = false;
  private launching = false;

  isRunning(): boolean {
    return this.launching || (this.activeChild !== null && !this.activeChild.killed);
  }

  detachForLauncherExit(): void {
    if (this.stopAntiCheatMonitor) {
      this.stopAntiCheatMonitor();
      this.stopAntiCheatMonitor = null;
    }
    this.activeChild = null;
  }

  stop(): void {
    if (this.stopAntiCheatMonitor) {
      this.stopAntiCheatMonitor();
      this.stopAntiCheatMonitor = null;
    }
    if (this.activeChild && !this.activeChild.killed) {
      this.stopRequested = true;
      this.activeChild.kill('SIGTERM');
    }
  }

  async launch(params: {
    dataDir: string;
    config: TenkaichiConfig;
    settings: LauncherSettings;
    account: StoredAccountRecord;
    serverPassword: string;
    skipPackSync?: boolean;
    onUpdateAccountTokens?: (updated: Awaited<ReturnType<typeof refreshMinecraftAccount>>) => void;
    onProgress: (ev: LaunchProgressEvent) => void;
    onLog: (line: string) => void;
  }): Promise<void> {
    if (this.isRunning()) {
      throw new Error('O Minecraft já está em execução.');
    }
    const cheatProc = await detectForbiddenCheatProcess();
    if (cheatProc) {
      throw new Error(`Software proibido detectado (${cheatProc}). Feche Cheat Engine / modificadores antes de iniciar o Tenkaichi.`);
    }
    this.launching = true;
    this.stopRequested = false;

    try {
    const { dataDir, config, settings, account, serverPassword, skipPackSync, onUpdateAccountTokens, onProgress, onLog } = params;

    // 1. Resolve Java 17 automatically (with instance-level cache)
    onProgress({ phase: 'checking_java', message: 'Verificando Java 17...', percent: 5 });
    const javaBin = settings.javaPath;
    let javaProbe: JavaProbeResult | null = null;
    if (!javaBin && this.cachedJavaProbe && this.cachedJavaProbe.major === 17 && fs.existsSync(this.cachedJavaProbe.path)) {
      javaProbe = this.cachedJavaProbe;
    } else {
      javaProbe = javaBin ? await probeJavaBinary(javaBin) : null;
      if (!javaProbe || javaProbe.major !== 17) {
        const detected = await detectJavaInstallations(dataDir);
        const j17 = detected.find((j) => j.major === 17);
        if (j17) {
          javaProbe = j17;
        } else {
          onProgress({ phase: 'downloading_java', message: 'Baixando Java 17 (Temurin)...', percent: 10 });
          javaProbe = await downloadAndInstallJava17(dataDir, (msg, pct) => {
            onProgress({ phase: 'downloading_java', message: msg, percent: pct });
          });
        }
      }
      if (!javaBin && javaProbe.major === 17) {
        this.cachedJavaProbe = javaProbe;
      }
    }
    onLog(`[Tenkaichi] Usando Java ${javaProbe.version}`);

    // 2. Refresh Microsoft Token if Original mode
    let accessToken = '0';
    let playerName = account.username;
    let uuid = account.uuid;
    let userType = 'msa';
    const effectiveClientId = (settings.msaClientId || config.msaClientId || '').trim();

    const instanceDir = settings.instanceDir || path.join(dataDir, 'instances', 'tenkaichi');

    // 2. Sync bundled DMZ pack first so remote modpack updates always win
    if (!skipPackSync) {
      await syncBundledPackAsync(instanceDir, resolveBundledPackDir());
    }

    // 3. Check remote modpack updates (obrigatório para jogar)
    if (config.updates?.modpackManifestUrl) {
      onProgress({ phase: 'downloading_files', message: 'Verificando atualização dos mods...', percent: 18 });
      // O jogo só abre com os mods do manifest: tenta 3x e, se falhar, não abre.
      let synced = false;
      for (let attempt = 1; attempt <= 3 && !synced; attempt++) {
        try {
          const modSync = await syncRemoteModpack(
            instanceDir,
            config.updates.modpackManifestUrl,
            (msg, pct) => onProgress({ phase: 'downloading_files', message: msg, percent: pct })
          );
          synced = !modSync.offline;
          if (synced && (modSync.updated > 0 || modSync.pruned > 0)) {
            onLog(`[Tenkaichi] Mods atualizados: ${modSync.updated} baixado(s), ${modSync.pruned} removido(s).`);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          onLog(`[Tenkaichi] Aviso: falha ao atualizar mods remotos (${msg}).`);
        }
        // publicação em andamento: dá tempo de a lista nova entrar no ar
        if (!synced && attempt < 3) await new Promise((r) => setTimeout(r, 5000));
      }
      if (!synced) {
        throw new Error('Não foi possível atualizar os mods. Verifique a internet e clique em Jogar de novo.');
      }
    }

    // 3. Resolve Java/Microsoft session
    if (account.mode === 'msa') {
      const expiresSoon = !account.mcAccessToken || !account.mcExpiresAt || Date.now() > account.mcExpiresAt - 120_000;
      if (expiresSoon) {
        if (!account.msaRefreshToken || !effectiveClientId) {
          if (account.mcAccessToken) {
            accessToken = account.mcAccessToken;
            onLog('[Tenkaichi] Aviso: sessão Microsoft próxima da expiração; usando token em cache.');
          } else {
            throw new Error('Sessão Microsoft expirada. Adicione a conta novamente.');
          }
        } else {
          onProgress({ phase: 'resolving_meta', message: 'Renovando sessão Microsoft...', percent: 15 });
          try {
            const refreshed = await refreshMinecraftAccount(effectiveClientId, account.msaRefreshToken);
            onUpdateAccountTokens?.(refreshed);
            accessToken = refreshed.mcAccessToken;
            playerName = refreshed.username;
            uuid = refreshed.uuid;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            const isSessionRejected = /expirada|não possui Minecraft|negada/i.test(msg);
            if (!isSessionRejected && account.mcAccessToken) {
              accessToken = account.mcAccessToken;
              onLog(`[Tenkaichi] Aviso: falha ao renovar sessão (${msg}); usando sessão em cache.`);
            } else {
              throw err;
            }
          }
        }
      } else {
        accessToken = account.mcAccessToken || '0';
      }
      userType = 'msa';
    } else {
      accessToken = '0';
      userType = 'mojang';
    }

    // 4. Download/Install official Mojang + Forge
    const launchData = await prepareMinecraftAndForge({
      dataDir,
      instanceDir,
      minecraftVersion: config.minecraftVersion,
      forgeVersion: config.forgeVersion,
      javaBinaryPath: javaProbe.path,
      onStatus: (phase, message, current, total) => {
        const percent = total && total > 0 && current !== undefined ? Math.round((current / total) * 100) : undefined;
        onProgress({ phase, message, current, total, percent });
      },
    });

    // 4. Ephemeral Tenkaichi Launcher Bridge Session (auto-login mod bypass)
    const bridgeSecret = settings.bridgeSecret || config.bridgeSecret;
    const bridgeSession = createEphemeralLauncherSession({
      mode: account.mode,
      username: playerName,
      uuid,
      password: account.mode === 'offline' ? serverPassword : '',
      secret: bridgeSecret,
      sessionDir: path.join(dataDir, 'runtime'),
    });

    // 5. Substitute official Mojang + Forge placeholders
    const classpathStr = launchData.classpath.join(path.delimiter);
    const substitutions: Record<string, string> = {
      '${auth_player_name}': playerName,
      '${version_name}': launchData.versionName,
      '${game_directory}': instanceDir,
      '${assets_root}': launchData.assetsDir,
      '${assets_index_name}': launchData.assetIndexId,
      '${auth_uuid}': uuid.replace(/-/g, ''),
      '${auth_access_token}': accessToken,
      '${user_type}': userType,
      '${version_type}': 'release',
      '${library_directory}': launchData.librariesDir,
      '${classpath_separator}': path.delimiter,
      '${natives_directory}': launchData.nativesDir,
      '${launcher_name}': 'Tenkaichi',
      '${launcher_version}': '1.0.0',
      '${classpath}': classpathStr,
      '${clientid}': effectiveClientId || 'tenkaichi',
      '${auth_xuid}': '0',
    };

    const applySubstitutions = (items: string[]) =>
      items.map((arg) => {
        let out = arg;
        for (const [k, v] of Object.entries(substitutions)) {
          out = out.replaceAll(k, v);
        }
        return out;
      });

    const gameArgs = applySubstitutions(launchData.gameArgsTemplate);
    gameArgs.push('--width', String(settings.windowWidth || 1280), '--height', String(settings.windowHeight || 720));

    if (settings.autoConnectServer && settings.serverHost) {
      gameArgs.push('--quickPlayMultiplayer', `${settings.serverHost}:${settings.serverPort || 25565}`);
    }

    const totalSysMb = Math.floor(os.totalmem() / (1024 * 1024));
    const safeMaxMb = Math.max(1536, Math.min(16384, totalSysMb > 2048 ? Math.floor(totalSysMb * 0.72) : 1536));
    // sem escolha do jogador: até ~3,5 GB de RAM, mais que 1536 de heap joga o jogo no swap e derruba o FPS
    const padraoMb = totalSysMb > 3584 ? Math.min(3072, safeMaxMb) : 1536;
    const memMb = Math.max(1024, Math.min(safeMaxMb, settings.memoryMb || padraoMb));
    const minMb = Math.min(512, memMb);
    const templatedJvm = applySubstitutions(launchData.jvmArgsTemplate);
    const optimizedJvm = buildOptimizedJvmFlags(templatedJvm, settings.jvmArgs || '');
    const hasCpInTemplate = optimizedJvm.includes('-cp') || optimizedJvm.includes('-classpath');

    const jvmArgs: string[] = [
      `-Xms${minMb}M`,
      `-Xmx${memMb}M`,
      '-Dminecraft.launcher.brand=Tenkaichi',
      '-Dminecraft.launcher.version=1.0.0',
      ...bridgeSession.jvmArgs,
      ...optimizedJvm,
      ...(hasCpInTemplate ? [] : ['-cp', classpathStr]),
      launchData.mainClass,
      ...gameArgs,
    ];

    onProgress({
      phase: 'launching',
      message: `Iniciando Tenkaichi (${account.mode === 'msa' ? 'Original' : 'Pirata'})...`,
      percent: 100,
    });
    onLog(`[Tenkaichi] Iniciando ${launchData.versionName} | Jogador: ${playerName} (${account.mode})`);

    const stdoutLogPath = path.join(instanceDir, 'logs', 'tenkaichi-launcher-stdout.log');
    let outFd: number | null = null;
    try {
      fs.mkdirSync(path.dirname(stdoutLogPath), { recursive: true });
      outFd = fs.openSync(stdoutLogPath, 'w');
    } catch {
      outFd = null;
    }

    const child = spawn(javaProbe.path, jvmArgs, {
      cwd: instanceDir,
      stdio: outFd !== null ? ['ignore', outFd, outFd] : 'ignore',
      detached: true,
      windowsHide: true,
      // Estas variáveis injetam -javaagent por fora do filtro de argumentos.
      env: { ...process.env, JAVA_TOOL_OPTIONS: '', _JAVA_OPTIONS: '', JDK_JAVA_OPTIONS: '' },
    });
    if (outFd !== null) {
      try {
        fs.closeSync(outFd);
      } catch {
        // ignore close failure
      }
    }
    child.unref();
    this.activeChild = child;

    onProgress({ phase: 'running', message: 'Minecraft em execução!', percent: 100 });

    const stopMonitor = startCheatProcessMonitor((procName) => {
      onLog(`[Tenkaichi Anti-Cheat] Processo proibido detectado em execução: ${procName}. Encerrando jogo.`);
      onProgress({
        phase: 'error',
        message: `Anti-Cheat: software proibido detectado (${procName}). O jogo foi encerrado.`,
      });
      if (this.activeChild && !this.activeChild.killed) {
        this.activeChild.kill('SIGTERM');
      }
    });
    this.stopAntiCheatMonitor = stopMonitor;

    const readTailLines = (): string[] => {
      let fd: number | null = null;
      try {
        fd = fs.openSync(stdoutLogPath, 'r');
        const size = fs.fstatSync(fd).size;
        const maxBytes = 65536;
        const start = Math.max(0, size - maxBytes);
        const len = size - start;
        if (len <= 0) return [];
        const buf = Buffer.allocUnsafe(len);
        fs.readSync(fd, buf, 0, len, start);
        return buf
          .toString('utf8')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(-30);
      } catch {
        return [];
      } finally {
        if (fd !== null) {
          try {
            fs.closeSync(fd);
          } catch {}
        }
      }
    };

    child.on('error', (err) => {
      stopMonitor();
      if (this.stopAntiCheatMonitor === stopMonitor) this.stopAntiCheatMonitor = null;
      bridgeSession.cleanup();
      this.activeChild = null;
      onLog(`[Tenkaichi ERRO] ${err.message}`);
      onProgress({ phase: 'error', message: `Erro ao iniciar: ${err.message}` });
    });

    child.on('close', (code, signal) => {
      stopMonitor();
      if (this.stopAntiCheatMonitor === stopMonitor) this.stopAntiCheatMonitor = null;
      bridgeSession.cleanup();
      const wasStoppedByUser = this.stopRequested;
      this.stopRequested = false;
      this.activeChild = null;

      if (wasStoppedByUser) {
        onLog('[Tenkaichi] Jogo encerrado pelo usuário.');
        onProgress({ phase: 'exited', message: 'Jogo encerrado.' });
        return;
      }

      onLog(`[Tenkaichi] Jogo encerrado com código ${code ?? 0}${signal ? ` (${signal})` : ''}.`);
      if (code === 143 || signal === 'SIGTERM') {
        onProgress({
          phase: 'error',
          message: 'Jogo encerrado pelo sistema (código 143 / pouca memória RAM ou SIGTERM). Tente ajustar a RAM em Configurações.',
        });
        return;
      }

      const recentLogs = readTailLines();
      const errorDetail =
        recentLogs.filter((l) => /ERROR|Exception|Caused by|Could not/i.test(l)).slice(-1)[0] ||
        recentLogs.slice(-1)[0];
      onProgress({
        phase: code === 0 || code === null ? 'exited' : 'error',
        message:
          code === 0 || code === null
            ? 'Pronto para jogar'
            : `Jogo fechou com código ${code}${errorDetail ? ` — ${errorDetail.slice(0, 120)}` : ''}`,
      });
    });
    } finally {
      this.launching = false;
    }
  }
}
