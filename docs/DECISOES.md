# Decisões

Cada decisão com o usuário vira uma linha: data, o que foi decidido, impacto técnico e onde aparece. A linha mais recente vale sobre a antiga.

| Data | Decisão | Impacto (api/dados) | Onde aparece |
|---|---|---|---|
| 2026-11-05 | **Bolsa dos EUA pelo TradingView:** a API interna (não oficial) do TradingView é a fonte das cotações dos EUA, porque é a única grátis que entrega milhares de ações por minuto. O usuário aceitou o risco (os termos proíbem acesso automatizado) e tem um cartão no Trello pessoal para trocar por uma API licenciada | `src/server/tradingview.ts` é o único módulo que fala com o TradingView; trocar a fonte = trocar esse módulo | Mapa das fontes dos EUA |
| 2026-11-05 | **Histórico das ações dos EUA pela Nasdaq:** gráfico do painel usa a API da Nasdaq (10 anos, já ajustado por desdobramento) | `src/server/nasdaq-history.ts`; os fechamentos ficam salvos no Postgres (linha abaixo) | Painel da ação |
| 2026-11-05 | **Histórico dos EUA salvo no nosso banco** ("para não ficarmos pingando toda hora"): 10 anos na primeira abertura da ação, depois só os dias novos, no máximo uma consulta à Nasdaq por ação por dia; se a Nasdaq reajustar o passado (desdobramento), refaz tudo | Tabelas `us_daily_closes` e `us_history_syncs`; backup do banco antes da migração | Painel da ação |
| 2026-11-05 | **Seletor de fonte com busca:** lista agrupada por país com bandeira, busca por índice ou país, no lugar do botão Ibovespa/B3 | `/api/heatmap?universe=` devolve uma fonte por vez; catálogo em `src/shared/universes.ts` | Cabeçalho |
| 2026-11-05 | **O padrão continua B3** ("o default tem que ser b3"); o Brasil vem primeiro na lista | `DEFAULT_UNIVERSE = 'b3'`; a escolha salva no navegador continua valendo | Primeira visita |
| 2026-11-05 | **Tudo registrado:** abrir, buscar e escolher no seletor viram eventos; cada busca no TradingView ou na Nasdaq vira `upstream_fetched` com tempo, linhas e erro | ClickHouse `events` | — |
| 2026-11-05 | **Depois dos EUA, o mundo todo:** seletor com bolsas de todos os países, busca por país ou bolsa; o usuário vai passar um site de exemplo | Cartão 368 no Quadro | — |
| 2026-11-05 | **Kanban do Quadro** (tag `hypeinvest`) para todo trabalho; sem time de subagentes por enquanto | — | Quadro |
