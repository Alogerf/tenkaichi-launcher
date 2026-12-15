# Guia Completo Tenkaichi DMZ — Servidor & Modpack

Documentação oficial gerada a partir da análise integral do mod **`tenkaichigeral-1.0.0.jar`** e das configurações ativas do DragonMine Z no servidor (`Forge 1.20.1`).

---

## 1. Visão Geral da Arquitetura do Modpack na Host

O ambiente do servidor utiliza **3 JARs principais** em `/mods`:

| Arquivo | Função |
| --- | --- |
| `dragonminez-2.2.1.jar` | Base Dragon Ball (raças, atributos, formas, missões, dimensões, estrutura HTC/Sala do Tempo). |
| `tenkaichi-modpack-1.0.0.jar` | Pacote complementar do modpack Tenkaichi. |
| `tenkaichigeral-1.0.0.jar` | **Mod central unificado (`tenkaichigeral`)** — reúne **11 módulos** + subsistemas administrativos e sociais do servidor. |

### Os 11 Módulos Unificados do `TenkaichiGeral`

1. **Core (`FloatingDamage`, `OrbsDMZ`, `RedZoneComet`, `Sagas`)**: dano flutuante, sistema de Orbs/Fragmentos e Auto-Status, evento PvP do Cometa na RedZone (`/esferas`), **46 entidades** exclusivas da Saga Clássica e ajuste de stack da *Senzu Bean* para **64**.
2. **`DMZPesca`**: sistema de pesca customizado com peixes especiais, spots (`/pescaspot`), armazém e economia integrada.
3. **`ImpactCombat`**: motor completo de combate corpo a corpo e defesa inspirado em *Xenoverse 2* / *Budokai Tenkaichi 3* (server-authoritative, 10 estilos de luta e comportamento tático de NPCs).
4. **`CustomGUI`**: interfaces personalizadas de diálogos, seleção de Sagas, redirecionamento em `[V]` (com **Kaioshin do Tempo sempre em 3D**), Parallel Quests (`PQ`), Torre, Clã, Party e VIP.
5. **`DMZCustomPassives`**: passivas raciais configuráveis, curva exponencial por classe (`ExponentialStatBalancer`), sistema de **Zenkai** (limite de atributos até `100.000`), **Sala do Tempo** (`/saladotempo` / `/saladetempo`) e **remoção total de ganho de TP parado** (`DisablePassiveTpMixin`).
6. **`DMZVisuals` + `TenkaichiMenu`** *(client-only)*: auras, shaders compatíveis com Oculus, itens 3D e tela inicial customizada do Tenkaichi.
7. **`TenkaichiAuth`**: autenticação (`/login`, `/register`, `/trocarsenha`) sem travar câmera em Spectator + **Auto-Login Bridge** integrado ao Tenkaichi Launcher.
8. **`TenkaichiClan`**: sistema de Clãs (níveis `0–30`), upgrades PvE, contratos semanais, placas/tags e ponto de encontro.
9. **`TenkaichiMarket`**: economia entre jogadores com Mercado Direto, Leilão, Armazém e Histórico (`/mercado`, `/leilao`, `/vender`, `/armazem`).
10. **`TenkaichiNametag`**: exibição de tags VIP, Clã e Título sobre a cabeça + formatação unificada de chat (`/tag`).
11. **`TenkaichiWarp`**: interface de teleporte (`/warp`), dimensões customizadas e gerenciamento (`/setwarp`, `/delwarp`, `/setdimnome`).
- **Subsistema `TenkaichiServer`**: economia de **Zenis**, Correio (`/correio`), Códigos promocionais e gerenciador nativo de **Ranks/VIPs e Permissões** (`Membro`, `vip1`–`vip5` e Staff `mod`/`adm`/`dono`/`dona`), sem depender de LuckPerms.

---

## 2. Sistema de Sagas & Progressão PvE

### Fluxo da História & Kaioshin do Tempo

- **Atalho `[V]` (`StoryWorldRedirectScreen`)**: exibe a **Kaioshin do Tempo sempre em 3D** (com rastreamento de mouse, sem fallback 2D) e direciona o jogador face a face com a Kaioshin no mundo da história.
- **Sagas Integradas**: `saga_classica`, `saga_z` e `saga_gt`, com **46 entidades customizadas** da Saga Clássica e **41 arenas conectadas** automaticamente na host.
- **Auto-Retorno Pós-Missão**: ao concluir qualquer missão de saga (`DMZEvent.QuestCompletedEvent`), o jogador (e sua party) é teleportado automaticamente após **1,5s (30 ticks)** de volta **de frente para a Kaioshin do Tempo**, com queda/velocidade zeradas.
- **Reset de Saga**:
  - `/reset saga` — reseta todo o progresso de sagas do próprio jogador e sincroniza na hora.
  - `/reset saga <all|todas|saga_classica|saga_z|saga_gt>` — reseta todas ou uma saga específica.
  - `/reset saga player <jogador> [sagaId]` e `/saga reset <jogador> [sagaId]` — resets administrativos.

### Multiplicadores de Dificuldade, Party & Ganho de TP

- **TP Parado Removido (100%)**: o mixin `DisablePassiveTpMixin` força `getPassiveTpGain()` a retornar **`0`**. Não existe ganho de TP ficando parado/AFK.
- **Fontes Ativas de TP**: hits em combate (`tpPerHit = 2`), kills, missões de saga, blocos viajados (`tpPer20BlocksTraveled = 1`), mineração/craft (`1` TP), treino dinâmico (`practiceXpMultiplier = 2.0`), gravidade, pesos e Sala do Tempo (`HTCTpMultiplier = 1.75x`).

| Configuração | Multiplicador / Valor |
| --- | --- |
| **Modo Easy** | HP inimigo `0.75x` \| Dano inimigo `0.5x` \| TP `1.25x` \| Recompensa `1.0x` |
| **Modo Hard** | HP inimigo `2.0x` \| Dano inimigo `1.5x` \| TP `1.25x` \| Recompensa `1.25x` |
| **Party (Grupo)** | Recompensa quest `1.45x` \| HP inimigo `1.25x`/player \| Dano inimigo `1.1x`/player \| Share TP `50%` |
| **Restrições Party** | Sem limite de membros (`-1`) \| Diferença máxima de nível: `500` |

---

## 3. Combate & PvP (`ImpactCombat` + `RedZoneComet`)

### Os 10 Estilos de Combate (5 Combos Cada)

| ID do Estilo | Nome no Jogo |
| --- | --- |
| `goku` | Goku (Estilo Mestre Tartaruga) |
| `vegeta` | Vegeta (Orgulho Saiyajin) |
| `broly` | Broly (Lendário Super Saiyajin) |
| `hit` | Hit (Assassino Lendário) |
| `piccolo` | Piccolo (Estratégia Namekuseijin) |
| `vegetto` | Vegetto (Fusão Potara Suprema) |
| `sword_agile` | Espada Ágil (Katana / Lâmina Rápida) |
| `greatsword` | Espada Pesada (Montante Colossal) |
| `scythe` | Foice (Dança da Foice Sombria) |
| `hammer_axe` | Machado / Martelo (Quebrador de Crânios) |

### Mecânicas de PvP & Defesa (`CombatDefenseState`)

| Mecânica | Valores Reais do Servidor |
| --- | --- |
| **Postura** | Base `150.0`, escala com `VIT + RES` até **`650.0`**, regen base **`1.65`/tick**. |
| **Guarda Direcional & Break** | Custo contínuo `0.085%` Ki + `0.22%` Stamina/tick; bloqueio consome `0.75%` Ki + `10%` Stamina; golpes pesados dão **`1.4x` dano na postura**. |
| **Guard Push** | Empurra atacante gastando **`3.0%` de Ki**. |
| **Perfect Parry** | Janela de **`8 ticks` (0,4s)** ao iniciar a guarda; restaura **`3.0%` Ki** e **`12%` Stamina** (`18 ticks` de cooldown no snap). |
| **Z-Vanish & Vanish War** | Janela de reação **`8 ticks`**, até **`6` encadeamentos** seguidos (`4.0%` Ki + `12%` Stamina; **`22%` Stamina** para escape de combo). |
| **Z-Step / Chase Dash** | Z-Step: **`2.0%` Ki + `6%` Stamina** \| Chase Dash: **`2.5%` Ki**. |
| **Super Counter** | Janela exata de **`4 ticks` (0,2s)**; cooldown de **`20 ticks`** se errar o timing. |
| **Combo Lock & Escape** | Trava até **`5 hits`** com `10 ticks` de hitstun; janela de escape de **`6 ticks`** (`28 ticks` cooldown). |
| **Combate Aéreo & Clash** | Air Launch (`18 ticks` CD), Aerial Hover (`45 ticks`), Aerial Recovery, Wall Bounce e **Clash Struggle (`30 ticks`)**. |

### Evento PvP RedZoneComet (`/esferas`)

- **Frequência & Local**: cai a cada **`60 minutos`** na dimensão `multiworld:redzone` (raio máximo de **`750` blocos** ao redor de `0, 0`).
- **Captura**: leva **`15 segundos`** no Altar; **qualquer combate interrompe a captura**.
- **Recompensas Padrão**: `1x tenkaichigeral:super_esfera` + `64x minecraft:diamond` no baú, usados para realizar desejos em `/esferas`.

---

## 4. Sala do Tempo (`/saladotempo` / `/saladetempo`)

Conecta diretamente à dimensão real do DMZ (`dragonminez:time_chamber` / `DMZStructures.TIMECHAMBER`), com multiplicador de TP de **`1.75x`** e rastreamento automático: **usar `/warp`, trocar de dimensão ou se afastar mais de `256` blocos** encerra a sessão e para o timer na hora, sem puxar o jogador de volta.

### Modos, Custos e Regen de Ki

| Modo / Duração | Custo (Zenis) | Multiplicador Regen de Ki |
| --- | --- | --- |
| **Solo — 15 min** | `5.000` | `1.5x` |
| **Solo — 30 min** | `10.000` | `3.0x` |
| **Solo — 60 min** | `18.000` | `5.0x` |
| **Duo — 15 min** | `7.000` | `1.5x` |
| **Duo — 30 min** | `14.000` | `3.0x` |
| **Duo — 60 min** | `25.000` | `5.0x` |

### Treino de Maestria e Fases

- **Modo Solo (Sombra)**: `5 XP` por hit na sombra, **`+150` Maestria** ao concluir uma fase dinâmica (`Normal` `300t`, `Special` `200t`, `Ultimate` `160t`, `Survive` `200t`, `Counter` `100t`) e **`+1.000` Maestria** ao derrotar a sombra.
- **Modo Duo**: **`80 XP`** por objetivo concluído em dupla (dano percentual de `5%`, respawn em `1%` HP).

---

## 5. Raças, Classes, Zenkai & "Qual é a Raça Mais Forte?"

### Sistema de Zenkai (Teto de Atributos)

| Nível Zenkai | Limite Máximo por Atributo | Custo (Zenis) |
| --- | --- | --- |
| **Base (Zenkai 0)** | `10.000` | — |
| **Zenkai 1** | `20.000` | `100.000` |
| **Zenkai 2** | `40.000` | `300.000` |
| **Zenkai 3 (Máx)** | **`100.000`** | `1.000.000` |

### Curva Exponencial por Classe (`ExponentialStatBalancer`)

Além do `statScaling` base do DMZ, o servidor aplica a fórmula contínua:

$$\text{Stat}_{\text{efetivo}} = \text{base} \times \left(1 + 0.22 \times \left(\frac{\text{base}}{1000}\right)^{0.45} \times m\right)$$

No cap máximo (`100.000`), um atributo com peso $m = 1.0$ recebe **~`+174,7%` de bônus (~`2.75x` o valor base)**.

| Classe | Perfis `m` (`STR / SKP / PWR / RES / VIT / ENE / STM`) | Função Recomendada |
| --- | --- | --- |
| **Warrior** | `1.00 / 0.55 / 0.25 / 0.55 / 1.00 / 0.25 / 1.00` | **Equilíbrio Melee + Vida + Stamina** (Meta PvP) |
| **Berserker** | `1.00 / 1.00 / 0.55 / 0.25 / 0.25 / 0.55 / 1.00` | **Dano Físico Máximo** (vidro canhão, pouca RES/VIT) |
| **Martial Artist** | `0.55 / 1.00 / 0.25 / 1.00 / 0.55 / 0.25 / 1.00` | **Strike Power + Resistência + Stamina** (Postura/Vanish) |
| **Paladin** | `0.25 / 1.00 / 0.25 / 1.00 / 0.55 / 0.55 / 0.55` | **Bruiser defensivo** com alto SKP e DEF (`0.336`) |
| **Tank** | `0.25 / 0.25 / 0.55 / 1.00 / 1.00 / 0.55 / 0.55` | **Frontline / Sobrevivência** (`DEF_scaling 0.384`) |
| **Spiritualist** | `0.25 / 0.55 / 1.00 / 0.55 / 0.25 / 1.00 / 0.25` | **Explosão de Ki** (`PWR_scaling 1.9`, `ENE_scaling 3.7`) |
| **Cleric** | `0.25 / 0.25 / 1.00 / 0.55 / 1.00 / 0.55 / 0.25` | **Ki Caster resistente** com foco em VIT e STM |

---

### Comparativo das 6 Raças Jogáveis & Ranking de Força

*(Soma-se a isso as formas compartilhadas: **Kaioken `x20`** = `1.65x` STR/SKP/PWR; **Ultimate** = `2.0x` STR/SKP/PWR).*

| Raça | Forma Máxima Ativa | Multipliers (`STR/SKP/PWR/DEF`) | Drain / `atkSpd` | Passiva Racial DMZ | Passiva `DMZCustomPassives` |
| --- | --- | --- | --- | --- | --- |
| **Majin** | `superdemon` (`legendaryforms`) | `5.0x / 5.0x / 5.0x / 3.625x` | **`0.0`** / **`1.0`** | Absorção (3x `+4%` STR/SKP/PWR + 30% HP) + Revive (`25%` HP) | **`vampiric_strike`** (`15%` Lifesteal melee em todo hit) |
| **Saiyan** | `ssjfullpower` (`legendaryforms`) | `5.0x / 5.0x / 5.0x / 3.625x` | `0.26` / **`1.0`** | Zenkai DMZ (3x **`+7.5%`** = **`+22.5%` STR/SKP/PWR** + 20% cura) | **`battle_fury`** (`+30%` dano causado com HP ≤ 30%) |
| **Bio-Android** | `xenomax` (`legendaryforms`) | **`5.1x / 5.1x / 5.1x / 3.6875x`** | `0.22` / **`1.0`** | Dreno de energia (`25%` drain ratio, CD `180s`) | *(Nenhuma atribuída por padrão)* |
| **Frost Demon** | `metal` / `metalcore` | `4.4x` (`1.0` spd) \| `5.1x` (`0.25` spd) | **`-0.05` / `-0.1`** *(regenera Ki!)* | **`+25%` TP ganho** (`frostDemonTPBoost 1.25`) | *(Config aponta `frieza_race` — ver alerta abaixo)* |
| **Namekian** | `buffednamek` (`legendaryforms`) | `5.0x / 5.0x / 5.0x / 3.625x` | `0.24` / **`1.0`** | Assimilação (4x **`+7.5%`** = **`+30%` STR/SKP/PWR** + 35% HP) | **`swift_recovery`** (`+15` Ki/s a cada tick interval) |
| **Human** | `chou_shiyoken` \| `fusedandroid` | `5.0x` \| `3.7 / 3.7 / 4.2x` (`3.0x` DEF) | `0.34` (`1.0` spd) \| **`0.0` (`0.85` spd)** | **`+40%` Ki Regen** (`humanKiRegenBoost 1.4`) | **`tenacious_will`** (`+4` RES e `+4` VIT fixos) |

#### Veredito: Qual é a Raça Mais Forte?

1. **Melhor Geral / Rei do PvP & Sustain — `Majin`**
   - A forma `superdemon` dá **`5.0x` em todos os stats de ataque** com **`0.0` de dreno de Ki** e velocidade **`1.0`**.
   - Acumula **`vampiric_strike` (`15%` de roubo de vida por golpe)**, **Absorção** (`+12%` em `STR/SKP/PWR` após 3 absorções) e ainda possui **Revive racial**. É a raça mais completa para duelos longos e bosses.
2. **Melhor Burst / Virada no PvP — `Saiyan`**
   - `ssjfullpower` entrega `5.0x` com `atkSpd 1.0`. Somando o Zenkai DMZ (`+22.5%` permanente em `STR/SKP/PWR`) com **`battle_fury` (`+30%` de dano abaixo de 30% de vida)**, tem o maior pico de dano explosivo do jogo.
3. **Maior Multiplicador Bruto / Tanque Ofensivo — `Bio-Android`**
   - `xenomax` é a única forma com **`5.1x` de dano e `3.6875x` de defesa mantendo velocidade de ataque `1.0`** (ao contrário de `metalcore` do Frost Demon, que cai para `atkSpd 0.25`).
4. **Melhor para Farm Rápido de TP & Spam de Ki — `Frost Demon`**
   - Possui **`1.25x` de TP natural** em todas as fontes e suas formas Metal (`metal` / `metalcore`) **têm dreno negativo (`-0.05` / `-0.1`), regenerando Ki enquanto transformado**.
5. **Maior Teto de Atributos Base Permanentes (Late-Game) — `Namekian`**
   - A Assimilação stacka 4 vezes (`+30%` direto em `STR/SKP/PWR`), superando até o Zenkai DMZ do Saiyajin em estatística pura acumulada antes da transformação.

#### Builds Meta Recomendadas

| Objetivo | Raça | Classe | Forma Alvo |
| --- | --- | --- | --- |
| **PvP 1v1 / Sustain** | **Majin** | `Warrior` ou `Martial Artist` | `superdemon` |
| **PvP Burst / One-Combo** | **Saiyan** | `Berserker` ou `Warrior` | `ssjfullpower` |
| **Bosses / Dano Melee Bruto** | **Bio-Android** | `Warrior` | `xenomax` |
| **Ki Nuker (Poder de Ki)** | **Frost Demon** ou **Human (Android)** | `Spiritualist` | `metalcore` (`5.1x`) ou `fusedandroid` (`4.2x` PWR, `0` drain) |
| **Farm de TP / Sagas Rápidas** | **Frost Demon** | `Warrior` / `Spiritualist` | `metal` |

---

### ⚠️ Alertas Técnicos de Balanceamento (Para Administração)

Análise direta dos arquivos em `/config/dmz_custom_passives-common.toml` vs `/config/dragonminez/races/`:

1. **`frieza_race:iron_skin` vs `frostdemon`**: a config padrão atribui `iron_skin` (`-12%` dano recebido) para `"frieza_race"`, mas a raça no DMZ chama-se **`frostdemon`**. Sem ajustar com `/dmzpassive add frostdemon iron_skin`, o Frost Demon joga sem a passiva customizada.
2. **`bioandroid` sem passiva custom**: não possui entrada em `dmz_custom_passives-common.toml` (pode receber uma passiva dedicada ou `executioner` via `/dmzpassive add bioandroid ...` se desejado).
3. **`tenacious_will` do Humano**: concede `+4` pontos fixos em `RES` e `VIT`, valor excelente no início do jogo, mas irrelevante perto do cap `100.000` (Zenkai 3).
4. **`cereal_jin`**: possui 2 passivas configuradas (`spatial_triggers` e `spatial_triggers_crisis`), porém não há pasta `cereal_jin` ativa em `config/dragonminez/races/`.

---

## 6. Clãs, Economia, Social & Comandos Essenciais

### Sistema de Clãs (`TenkaichiClan`)

- **Progressão**: Níveis `0` a `30` (cap semanal: `3.500` EXP/membro e `17.500` EXP/clã; farm diário: `100` EXP; medalha desbloqueada no nível `25`).
- **Upgrades PvE do Clã**:
  - **Fúria PvE**: até **`+15%` dano PvE** (`3%`/nível, máx 5).
  - **Guarda PvE**: até **`+12.5%` redução de dano PvE** (`2.5%`/nível, máx 5).
  - **Sabedoria do Clã**: até **`+25%` bônus EXP de clã** (`5%`/nível, máx 5).
  - **Saque de Zeni**: até **`+20%` Zeni extra em mobs** (`5%`/nível, máx 4).
  - **Ponto de Encontro**: libera teleporte para a base do clã.

### Economia, Mercado, Orbs & Pesca

- **Economia & Correio**: moeda oficial **Zenis** (`/pay`, `/money`), códigos resgatáveis (`/codigo`) e caixa de correio (`/correio`).
- **Mercado (`/mercado`, `/leilao`, `/vender`, `/armazem`)**: compra direta, leilões competitivos e coleta segura no armazém.
- **Orbs & Auto-Status (`/orb`, `/autoorb`, `/upar`, `/stats`)**: automação de up de atributos, uso em lote e troca de fragmentos.
- **Pesca (`/peixe`, `/peixes`, `/pescaspot`)**: spots dedicados com peixes raros e conversão em economia.
- **Ranks VIP & Staff (`TenkaichiRankManager`)**: `Membro` → `vip1` (**Yamcha**) → `vip2` (**Piccolo**) → `vip3` (**Goku**) → `vip4` (**Bills**) → `vip5` (**Zeno**), além de `mod`, `adm`, `dono`, `dona`.

### Guia Rápido de Comandos para Jogadores

| Categoria | Comandos Principais |
| --- | --- |
| **Sagas & Progressão** | Tecla `[V]` (Kaioshin 3D) \| `/reset saga` \| `/reset saga <saga_classica\|saga_z\|saga_gt>` \| `/menu` \| `/missoes` \| `/sair` |
| **Treino & Sala do Tempo** | `/saladotempo` ou `/saladetempo` \| `/zenkai` |
| **Eventos & Mundo** | `/warp` \| `/esferas` (RedZone Comet) \| `/peixe` \| `/armazem` |
| **Economia & Clãs** | `/mercado` \| `/leilao` \| `/vender` \| `/pay` \| `/clan` \| `/correio` \| `/vip` |
| **Orbs & Atributos** | `/autoorb` \| `/orb` \| `/upar` \| `/stats` |
| **Conta & Visual** | `/login` \| `/register` \| `/trocarsenha` \| `/tag` |
