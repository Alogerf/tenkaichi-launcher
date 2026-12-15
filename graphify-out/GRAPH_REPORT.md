# Graph Report - Launcher pc  (2026-11-27)

## Corpus Check
- 526 files · ~2,876,729 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 278 file(s) not represented in the graph (top: .pak 116, .toml 78, .ini 21)

## Summary
- 553 nodes · 955 edges · 25 communities (21 shown, 4 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- launcher.test.ts
- App.tsx
- package.json
- gameRunner.js
- minecraftDownloader.ts
- security.js
- main.js
- minecraftDownloader.js
- Guia Completo Tenkaichi DMZ — Servidor & Modpack
- AccountStore
- localVault.ts
- server.js
- localVault.js
- compilerOptions
- javaManager.js
- WikiView.tsx
- AccountStore
- compilerOptions
- scripts
- bun-test.d.ts
- AuthEngine
- microsoft.js
- Tenkaichi Launcher
- Como Funciona o Combate — Guia Rápido do Jogador (`ImpactCombat`)

## God Nodes (most connected - your core abstractions)
1. `AccountStore` - 20 edges
2. `AccountStore` - 17 edges
3. `compilerOptions` - 17 edges
4. `prepareMinecraftAndForge()` - 15 edges
5. `LauncherAccount` - 14 edges
6. `prepareMinecraftAndForge()` - 13 edges
7. `LocalVault` - 12 edges
8. `scripts` - 12 edges
9. `compilerOptions` - 12 edges
10. `AuthEngine` - 11 edges

## Surprising Connections (you probably didn't know these)
- `AuthGateScreenProps` --references--> `LauncherAccount`  [EXTRACTED]
  src/components/AuthGateScreen.tsx → shared/types.ts
- `AccountsFile` --references--> `StoredAccountRecord`  [EXTRACTED]
  electron/auth/accountStore.ts → shared/types.ts
- `Window` --references--> `TenkaichiAPI`  [EXTRACTED]
  src/vite-env.d.ts → shared/types.ts
- `AccountStore` --references--> `StoredAccountRecord`  [EXTRACTED]
  electron/auth/accountStore.ts → shared/types.ts
- `LauncherSessionFilePayload` --references--> `AccountMode`  [EXTRACTED]
  electron/launcher/launcherBridge.ts → shared/types.ts

## Import Cycles
- None detected.

## Communities (25 total, 4 thin omitted)

### Community 0 - "launcher.test.ts"
Cohesion: 0.08
Nodes (40): exchangeMsaTokenForMinecraft(), formatDashedUuid(), pollDeviceCodeToMinecraft(), refreshMinecraftAccount(), sleep(), startDeviceCodeFlow(), TokenResponse, copyIfMissingOrDifferentSize() (+32 more)

### Community 1 - "App.tsx"
Cohesion: 0.08
Nodes (34): SettingsStore, api, lucide-react, react, DeviceCodePrompt, LauncherSettings, LaunchProgressEvent, ServerStatus (+26 more)

### Community 2 - "package.json"
Cohesion: 0.05
Nodes (39): api, electron_1, author, dependencies, adm-zip, lucide-react, react, react-dom (+31 more)

### Community 3 - "gameRunner.js"
Cohesion: 0.08
Nodes (26): copyIfMissingOrDifferentSize(), copyIfMissingOrDifferentSizeAsync(), node_fs_1, node_path_1, seedDirectoryRecursive(), seedDirectoryRecursiveAsync(), syncBundledPack(), syncBundledPackAsync() (+18 more)

### Community 4 - "minecraftDownloader.ts"
Cohesion: 0.12
Nodes (28): currentMojangArch(), currentMojangOsName(), dedupeLibraries(), downloadFile(), DownloadTask, fetchJson(), fileMatchesVerifiedAsync(), filterPendingDownloadTasks() (+20 more)

### Community 5 - "security.js"
Cohesion: 0.07
Nodes (15): node_crypto_1, node_fs_1, node_path_1, offline_1, security_1, node_crypto_1, normalizeEmail(), SlidingRateLimiter (+7 more)

### Community 6 - "main.js"
Cohesion: 0.10
Nodes (21): accountStore_1, appendLauncherLog(), bundledPackSync_1, createWindow(), electron_1, gameRunner_1, localVault_1, microsoft_1 (+13 more)

### Community 7 - "minecraftDownloader.js"
Cohesion: 0.15
Nodes (24): adm_zip_1, currentMojangArch(), currentMojangOsName(), dedupeLibraries(), downloadFile(), fetchJson(), fileMatchesVerifiedAsync(), filterPendingDownloadTasks() (+16 more)

### Community 8 - "Guia Completo Tenkaichi DMZ — Servidor & Modpack"
Cohesion: 0.08
Nodes (24): 1. Visão Geral da Arquitetura do Modpack na Host, 2. Sistema de Sagas & Progressão PvE, 3. Combate & PvP (`ImpactCombat` + `RedZoneComet`), 4. Sala do Tempo (`/saladotempo` / `/saladetempo`), 5. Raças, Classes, Zenkai & "Qual é a Raça Mais Forte?", 6. Clãs, Economia, Social & Comandos Essenciais, ⚠️ Alertas Técnicos de Balanceamento (Para Administração), Builds Meta Recomendadas (+16 more)

### Community 9 - "AccountStore"
Cohesion: 0.21
Nodes (6): AccountsFile, AccountStore, SafeStorageLike, MicrosoftAuthBundle, LauncherAccount, StoredAccountRecord

### Community 10 - "localVault.ts"
Cohesion: 0.16
Nodes (11): hashPasswordScrypt(), LocalVault, LocalVaultAuthResult, SafeStorageProvider, validateVaultPassword(), VaultPayload, VaultUserRecord, verifyPasswordScrypt() (+3 more)

### Community 11 - "server.js"
Cohesion: 0.14
Nodes (13): escapeHtml(), GmailSmtpMailer, nodemailer_1, authEngine_1, engine, mailer_1, node_http_1, node_os_1 (+5 more)

### Community 12 - "localVault.js"
Cohesion: 0.18
Nodes (9): hashPasswordScrypt(), LocalVault, node_crypto_1, node_fs_1, node_os_1, node_path_1, offline_1, validateVaultPassword() (+1 more)

### Community 13 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleResolution, noEmit (+10 more)

### Community 14 - "javaManager.js"
Cohesion: 0.16
Nodes (15): adm_zip_1, detectJavaInstallations(), downloadAndInstallJava17(), execFileAsync, httpClient_1, node_child_process_1, node_fs_1, node_path_1 (+7 more)

### Community 15 - "WikiView.tsx"
Cohesion: 0.16
Nodes (16): CombatSubTab, TABS, WikiTab, WIKI_CLASSES, WIKI_COMMANDS, WIKI_COUNTERS, WIKI_MOVES, WIKI_RACES (+8 more)

### Community 17 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, esModuleInterop, lib, module, moduleResolution, outDir, resolveJsonModule, rootDir (+5 more)

### Community 18 - "scripts"
Cohesion: 0.17
Nodes (12): scripts, build, build:electron, build:renderer, dev, dev:electron, package:all, package:linux (+4 more)

### Community 21 - "microsoft.js"
Cohesion: 0.48
Nodes (5): exchangeMsaTokenForMinecraft(), formatDashedUuid(), pollDeviceCodeToMinecraft(), refreshMinecraftAccount(), sleep()

### Community 22 - "Tenkaichi Launcher"
Cohesion: 0.33
Nodes (5): Comandos, Compilação do Mod Integrado, Documentação REA, Funcionalidades, Tenkaichi Launcher

### Community 23 - "Como Funciona o Combate — Guia Rápido do Jogador (`ImpactCombat`)"
Cohesion: 0.40
Nodes (4): 1. Controles Principais, 2. Qual Counter Usar em Cada Situação?, 3. Os 10 Estilos de Combate (5 Combos Cada), Como Funciona o Combate — Guia Rápido do Jogador (`ImpactCombat`)

## Knowledge Gaps
- **10 isolated node(s):** `RFC-4122`, `RFC-4122`, `@types/adm-zip`, `@types/node`, `@types/react` (+5 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 238 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `electron` connect `package.json` to `launcher.test.ts`, `App.tsx`, `main.js`?**
  _High betweenness centrality (0.251) - this node is a cross-community bridge._
- **What connects `RFC-4122`, `RFC-4122`, `@types/adm-zip` to the rest of the system?**
  _10 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `launcher.test.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07853107344632769 - nodes in this community are weakly interconnected._
- **Why does `AccountStore` connect `AccountStore` to `security.js`?**
  _High betweenness centrality (0.048) - this node is a cross-community bridge._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.0803633822501747 - nodes in this community are weakly interconnected._
- **Why does `AccountStore` connect `AccountStore` to `launcher.test.ts`?**
  _High betweenness centrality (0.039) - this node is a cross-community bridge._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.04994192799070848 - nodes in this community are weakly interconnected._