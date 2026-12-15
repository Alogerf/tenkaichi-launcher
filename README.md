# Tenkaichi Launcher

Launcher oficial cross-platform (**Linux** e **Windows**) para Minecraft `1.20.1` + Forge `47.4.10`, com suporte a contas **Original (Microsoft/Xbox Live)** e **Pirata (Offline)**, e **auto-login integrado** com o mod `TenkaichiGeral`.

## Funcionalidades
- **Visual Tenkaichi**: interface dark-blue inspirada no layout de referência, com Hero Banner, carrossel de Novidades, status do servidor em tempo real (Minecraft Server List Ping TCP), cards rápidos e Discord.
- **Original & Pirata**:
  - **Original (Microsoft)**: OAuth2 Device Code -> Xbox Live -> XSTS -> Minecraft Services -> Perfil + Skin, com refresh automático.
  - **Pirata (Offline)**: validação de nick, UUIDv3 determinístico (`OfflinePlayer:<nick>`) compatível com Prism/Forge/Bukkit e senha opcional do servidor criptografada localmente (`safeStorage` / AES-256-GCM).
- **Auto-Login no Mod (`TenkaichiGeral`)**:
  - Ao clicar em **Jogar Agora**, o launcher gera um arquivo efêmero (`0600`) com token HMAC-SHA256 e passa `-Dtenkaichi.launcher=true` + `-Dtenkaichi.launcher.sessionFile=<path>`.
  - O mod (`TenkaichiLauncherSession` + `TenkaichiAuthClient` + `TenkaichiAuthServerEvents`) valida a assinatura no servidor e pula automaticamente a `TenkaichiLoginScreen`.
  - Quem entra por outro launcher continua passando pela tela normal de login/registro.
- **Java 17 & Downloads Automáticos**:
  - Detecta Java 17 local (incluindo instalações do Prism/sistema) ou baixa automaticamente o **Eclipse Temurin 17** para Linux/Windows.
  - Baixa Minecraft `1.20.1`, Forge `47.4.10`, LWJGL `3.3.1`, assets e natives por sistema operacional.

## Comandos

```bash
# Instalar dependências
bun install

# Checagem de tipos + testes + build
bun run typecheck
bun test
bun run build

# Rodar interface web em modo dev
bun run dev

# Rodar app desktop Electron em desenvolvimento
bun run dev:electron

# Gerar pacote Linux (AppImage + unpacked)
bun run package:linux

# Gerar instalador/portátil Windows (.exe NSIS + Portable)
bun run package:win
```

## Compilação do Mod Integrado
O mod `TenkaichiGeral` em `/home/alogerf/Documentos/TenkaichiGeral` foi atualizado com a ponte `LauncherBridgeConfig`, `TenkaichiLauncherSession` e pacote `LauncherAutoAuthC2S`.
O JAR compilado fica em:
`/home/alogerf/Documentos/TenkaichiGeral/build/libs/tenkaichigeral-1.0.0.jar`

Coloque o mesmo JAR no cliente e no servidor. O segredo compartilhado pode ser ajustado em:
- Launcher: `config/tenkaichi.config.json` (`bridgeSecret`)
- Servidor: `config/tenkaichi_auth/launcher_bridge.json` (`sharedSecret`)

## Documentação REA
Veja [docs/PRISM_LAUNCHER_REA.md](docs/PRISM_LAUNCHER_REA.md) para os detalhes técnicos extraídos do Prism Launcher.
