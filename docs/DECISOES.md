# Decisões de Arquitetura

Registro das decisões técnicas adotadas no projeto, em ordem cronológica (entradas mais recentes prevalecem sobre as anteriores).

| Data | Decisão | Impacto técnico | Onde aparece |
|---|---|---|---|
| 2026-11-05 | **Histórico dos EUA via Nasdaq com cache persistido no Postgres:** baixa 10 anos na primeira abertura do ativo e sincroniza no máximo uma vez por dia por ticker, refazendo o histórico completo se houver reajuste por desdobramento | Tabelas `us_daily_closes` e `us_history_syncs`; módulo `apps/api/src/modules/markets/global/` | Painel da ação (EUA) |
| 2026-11-05 | **Seletor global de mercados com B3 como padrão:** suporte a 60 países e 186 índices/bolsas com busca por país, bolsa ou índice; Brasil (`b3`) é o padrão inicial e a preferência fica salva no navegador | `DEFAULT_UNIVERSE = 'b3'`; catálogo compartilhado em `packages/contracts/src/` | Cabeçalho / Seletor de fonte |
| 2026-11-05 | **Gráfico histórico habilitado para Brasil e EUA:** demais bolsas exibem variações consolidadas (`30D`, `YTD`, `1A`, `Tudo`) no painel | Campo `chartAvailable` no snapshot do heatmap | Painel da ação |
| 2026-11-05 | **Swagger/OpenAPI restrito a ambiente local:** `/api/docs` só é montado quando `API_DOCS=true`; em produção responde `404` | `apps/api/src/app.setup.ts` | `/api/docs` |
| 2026-11-05 | **Telemetria de produto e upstreams em ClickHouse:** interações de navegação e latência/erros de provedores gravados em lotes assíncronos | `apps/api/src/modules/analytics/` (`events` e `requests`) | ClickHouse |
| 2026-12-04 | **Monólito modular com NestJS 11 + Fastify 5 em Node 22 LTS:** workspace separado em `packages/contracts`, `apps/api` e `apps/web`, mantendo Drizzle, Postgres, ClickHouse, Zod e React/Vite | Módulos isolados em `apps/api/src/modules/` (`health`, `analytics`, `visitors`, `discord`, `markets/{b3,global}`), `@nestjs/throttler`, Helmet compatível com iframe do Discord e graceful shutdown | Monorepo inteiro |
| 2026-12-04 | **Postgres 18 como versão padrão em dev e produção:** elimina divergência de volume e comportamento entre ambiente local e deploy | `docker-compose.yml` e `infra/main.tf` | Banco de dados |
| 2026-12-05 | **Seed da B3 via `COPY` atômico + `seed_state` versionado por hash + backfill automático via COTAHIST oficial da B3:** carga inicial rápida (~25s), imune a interrupções parciais, e preenchimento automático de pregões faltantes via `COTAHIST_D` | `apps/api/src/database/seed.ts`, `apps/api/src/modules/markets/b3/b3-cotahist.client.ts` e `b3-close-recorder.service.ts` | Startup / Cron B3 |
