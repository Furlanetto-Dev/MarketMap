# MarketMap

Mapa de calor interativo (treemap) de ações da **B3** e bolsas globais, com histórico de preços ajustado por desdobramentos/grupamentos/bonificações, comparação por período (`1D`, `30D`, `YTD`, `1A`, `Tudo`) e suporte a execução embarcada como **Discord Activity**.

<p align="center">
  <a href="https://market-map.furlanetto.me" target="_blank" rel="noopener noreferrer">
    <img src="https://market-map.furlanetto.me/api/embed/heatmap.svg?universe=ibov&period=1d&theme=auto" alt="MarketMap — Ibovespa ao vivo" width="100%" />
  </a>
</p>

<details>
  <summary>Ver outros mercados ao vivo (S&amp;P 500 · B3 30D)</summary>
  <br />
  <a href="https://market-map.furlanetto.me" target="_blank" rel="noopener noreferrer">
    <img src="https://market-map.furlanetto.me/api/embed/heatmap.svg?universe=sp500&period=1d&theme=auto" alt="MarketMap — S&P 500 ao vivo" width="100%" />
  </a>
  <br /><br />
  <a href="https://market-map.furlanetto.me" target="_blank" rel="noopener noreferrer">
    <img src="https://market-map.furlanetto.me/api/embed/heatmap.svg?universe=ibov&period=30d&theme=auto" alt="MarketMap — Ibovespa 30D" width="100%" />
  </a>
</details>

> **[Abrir app interativo →](https://market-map.furlanetto.me)** · Internamente os pacotes e serviços usam o namespace `hypeinvest`.

## Embed ao vivo (GitHub README / Discord / sites)

Qualquer mercado suportado pode ser embutido via `GET /api/embed/heatmap` (negocia **SVG** para GitHub/web e **PNG** para Discord/redes sociais) ou explicitamente por extensão (`.svg` / `.png`):

```markdown
[![MarketMap — Ibovespa](https://market-map.furlanetto.me/api/embed/heatmap?universe=ibov&period=1d&theme=auto)](https://market-map.furlanetto.me)
```

No **Discord**, basta colar o link do app (`https://market-map.furlanetto.me/?universe=ibov`) para exibir o card OpenGraph com preview ao vivo, ou colar direto `https://market-map.furlanetto.me/api/embed/heatmap.png?universe=ibov`.

| Parâmetro | Padrão | Opções |
|---|---|---|
| `universe` | `b3` | `b3`, `ibov`, `sp500`, `nasdaq100` ou qualquer índice do catálogo (186 fontes) |
| `period` | `1d` | `1d`, `30d`, `ytd`, `1y`, `all` |
| `theme` | `dark` | `dark`, `light`, `auto` (segue `prefers-color-scheme`; resolve para `dark` em PNG) |
| `format` | auto | `svg` ou `png` (em `/api/embed/heatmap`) |
| `width` | `960` | Inteiro entre `480` e `1600` |
| `height` | `540` | Inteiro entre `300` e `1000` |

## Stack

- **Backend (`apps/api`)**: Monólito modular em **NestJS 11 + Fastify 5** rodando em **Node 22 LTS**, com Drizzle ORM, Zod, `@nestjs/schedule`, `@nestjs/throttler` e `@fastify/helmet`.
- **Frontend (`apps/web`)**: **React 19 + Vite + Tailwind CSS v4**, treemap com `d3-hierarchy`, gráficos com `recharts` e integração `@discord/embedded-app-sdk`.
- **Contratos compartilhados (`packages/contracts`)**: Tipos, catálogos de universos/índices e validações compartilhadas entre API e frontend.
- **Banco de dados & Analytics**: **PostgreSQL 18** (histórico diário, eventos societários da B3, visitantes e estado de seed) + **ClickHouse** (eventos de uso e telemetria de provedores).
- **Toolchain**: **Bun** para workspaces, scripts e build; **Node 22 LTS** no runtime da API em produção.

## Estrutura de pastas

```text
.
├── apps/
│   ├── api/                 # Monólito modular NestJS + Fastify
│   │   ├── src/
│   │   │   ├── common/      # Utilitários HTTP, datas, mercado, filtros
│   │   │   ├── config/      # Validação de ambiente (Zod)
│   │   │   ├── database/    # Drizzle schema, migrate, seed (COPY atômico)
│   │   │   └── modules/     # analytics, discord, health, markets/{b3,global}, visitors
│   │   └── test/            # Testes unitários e de integração (Vitest)
│   └── web/                 # SPA React + Vite organizada por features
│       └── src/
│           ├── features/    # heatmap, source-picker, stock-panel, discord
│           └── shared/      # hooks, formatação, cliente HTTP
├── packages/
│   └── contracts/           # Contratos e catálogo de mercados compartilhados
├── drizzle/                 # Migrations SQL do PostgreSQL
├── seed/                    # Fechamentos históricos e eventos societários da B3
├── scripts/                 # Scripts de seed, COTAHIST e reajuste
├── infra/                   # Terraform (Dokploy + Hostinger DNS)
└── docs/                    # Decisões arquiteturais (docs/DECISOES.md)
```

## Como rodar localmente

### Pré-requisitos

- [Bun](https://bun.sh/) `>= 1.3`
- [Node.js](https://nodejs.org/) `>= 22`
- Docker + Docker Compose (opcional, necessário apenas para Postgres 18 e ClickHouse locais)

### 1. Instalar dependências

```bash
bun install --frozen-lockfile
cp .env.example .env
```

### 2. Modo rápido (sem banco e com cotações simuladas)

```bash
bun run dev:fake
```

### 3. Modo completo (com Postgres 18, ClickHouse e histórico real da B3)

```bash
bun run db:up        # sobe Postgres 18 (5440) e ClickHouse (8124)
bun run db:migrate   # aplica migrations Drizzle
bun run db:seed      # carrega histórico da B3 via COPY e aplica ajustes (~25s)
bun run dev          # sobe API + frontend em paralelo
```

Com `API_DOCS=true` no `.env`, a documentação OpenAPI fica disponível em `/api/docs` (desabilitada em produção).

## Variáveis de ambiente

Veja [.env.example](.env.example) para a lista completa:

| Variável | Obrigatória | Descrição |
|---|---|---|
| `PORT` | Não (`8811`) | Porta HTTP da API |
| `BRAPI_TOKEN` | Não | Token da Brapi para cotações em tempo real da B3 |
| `QUOTES_FAKE` | Não (`false`) | Usa provedor sintético da B3 em desenvolvimento/testes |
| `DATABASE_URL` | Não | URL do PostgreSQL (habilita histórico persistido e visitantes) |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | Não | Credenciais OAuth para modo Discord Activity |
| `TRUSTED_PROXY_HOPS` | Não (`0`) | Número de proxies reversos confiáveis na frente da API |
| `CLICKHOUSE_URL` / `USER` / `PASSWORD` / `DATABASE` | Não | Configuração opcional de analytics no ClickHouse |
| `API_DOCS` | Não (`false`) | Habilita Swagger/OpenAPI em `/api/docs` |
| `WARMER_TOP_UNIVERSES` / `WARMER_INTERVAL_MS` / `WARMER_SEED_UNIVERSES` | Não (`5` / `45000` / `b3,sp500,nasdaq100`) | Pré-aquecimento em background das bolsas mais acessadas (ClickHouse + memória; `0` desativa) |

## Scripts principais

```bash
bun run build          # typecheck + build de contracts, api e web
bun run typecheck      # checagem de tipos em todos os workspaces
bun run test           # testes do frontend (bun test) e da API (vitest)
bun run db:migrate     # aplica migrations SQL do PostgreSQL
bun run db:seed        # executa seed completo da B3 (aceita --if-empty)
bun run seed:cotahist  # sincroniza pregões mais recentes da B3 (COTAHIST oficial) na seed
bun run seed:b3-events # atualiza seed/b3-share-events.csv com eventos societários da B3
bun run db:readjust    # recalcula ajustes por desdobramento/grupamento/bonificação
```

## Infraestrutura e deploy

O [Dockerfile](Dockerfile) gera uma imagem multi-stage com runtime `node:22-alpine` que executa `migrate.js` e `seed.js --if-empty` antes de iniciar o servidor HTTP. O diretório [infra/](infra/) contém a definição Terraform parametrizada para deploy via Dokploy (veja [infra/.env.example](infra/.env.example)).

## Dados de mercado

- **B3 (histórico e backfill automático):** séries históricas oficiais **COTAHIST** da B3 + eventos societários públicos da B3.
- **B3 (cotações intradiárias):** Brapi.
- **Mercados globais / EUA:** TradingView (heatmap) e Nasdaq (histórico diário ajustado).

## Licença

Distribuído sob a licença [MIT](LICENSE).
