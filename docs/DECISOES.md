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
| 2026-11-05 | **Bolsas do mundo todo** ("quero USA e br como primeiros"): 60 países e 186 fontes do TradingView; EUA, Brasil e depois os países em ordem alfabética; busca pelo nome do país (português ou inglês), da bolsa ou do índice | Catálogo gerado em `src/shared/world-sources.ts`; Europa consulta vários mercados com valor de mercado em dólar; preço na moeda de cada ação | Seletor de fonte |
| 2026-11-05 | **Fora dos EUA, índices completos:** preferenciais, units e fundos listados entram quando fazem parte do índice; quando a mesma empresa aparece em duas classes (PETR3/PETR4), fica a mais negociada | `excludesPreferred` só nos EUA | Mapa |
| 2026-11-05 | **Gráfico só nos EUA e no Brasil por enquanto;** nas outras bolsas o painel mostra as variações 30D/YTD/1A/Tudo | `chartAvailable` no snapshot; cartão 370 no Quadro | Painel da ação |
| 2026-11-05 | **Kanban do Quadro** (tag `hypeinvest`) para todo trabalho; sem time de subagentes por enquanto | — | Quadro |
| 2026-11-05 | **Swagger só no ambiente local:** documentação OpenAPI da API em `/api/docs`, ligada por `API_DOCS=true` no `.env` local; produção não define a variável e a rota responde 404 | `src/server/api-docs.ts` gera o OpenAPI a partir dos schemas zod; um teste falha se uma rota nova da API ficar sem documentação | `localhost:5200/api/docs` |
