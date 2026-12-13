// Every string of the staff area (PRD 0006), pt-BR, as in the design.

export const adminCopy = {
  badge: "Admin",
  navLabel: "Administração",
  kpis: "Indicadores",
  users: "Usuários",
  backToApp: "Voltar ao app",
  team: "Equipe Pinbox",
  logged: "Seu acesso a esta área fica registrado.",

  kpisSubtitle:
    "Números agregados de todas as contas. Recortes com menos de 10 pessoas ficam ocultos.",
  period: "Período",
  periodLabel: (days: number) => `${days} dias`,

  northStarLabel: "Métrica principal · esta semana",
  northStarText:
    "fecharam pelo menos um loop: resolveram um post-it ou tiveram resposta num Aguardando",
  northStarChange: (change: string) => `${change} em relação à semana passada`,
  northStarShare: (share: string) => `${share} dos ativos`,
  sparkCaption: "Últimas 12 semanas",
  sparkAria: (first: number, last: number) =>
    `Pessoas que fecharam um loop por semana, de ${first} para ${last} em 12 semanas`,

  activesLabel: "Ativos na semana",
  activesLine: (connected: string, change: string) =>
    `de ${connected} ${connected === "1" ? "conta conectada" : "contas conectadas"} · ${change}`,
  signupsLabel: "Novos cadastros",
  signupsLine: (days: number) => `permitiram o Gmail em ${days} dias`,
  activationLabel: "Ativação em 48 h",
  activationLine: (activated: number, eligible: number) =>
    `${activated} de ${eligible} resolveram um post-it`,
  week4Label: "Retenção na semana 4",
  week4Line: "turmas com 4 semanas ou mais",

  acquisition: "Aquisição",
  acquisitionText: "Do primeiro clique na página de entrada até o primeiro quadro, no período.",
  funnel: "Funil de entrada",
  funnelHeader: (visits: string, rate: string) =>
    `${visits} visitas à página · ${rate} clicaram em "Continuar com o Google"`,
  funnelSteps: {
    clicked: 'Clicaram em "Continuar com o Google"',
    granted: "Permitiram o Gmail",
    aiConnected: "Conectaram uma IA",
    firstBoard: "Viram o primeiro quadro",
  },
  ofVisits: (rate: string) => `${rate} das visitas`,
  ofPrevious: (rate: string) => `${rate} do passo anterior`,
  stepTip: (step: string, people: string) => `${step}: ${people}`,
  biggestDrop: "Maior queda:",
  biggestDropText: (from: string, to: string, rate: string) =>
    `de “${from.replaceAll('"', "")}” para “${to}”, só ${rate} passam.`,
  noDrop: "nenhuma queda no período.",
  timeToBoardLabel: "Tempo até o primeiro post-it",
  timeToBoardLine: "mediana, do login ao primeiro quadro",
  refusalsLabel: "Recusaram o acesso ao Gmail",
  refusalsLine: 'voltaram com "O Pinbox precisa ler seu Gmail"',

  retention: "Retenção",
  retentionText:
    "Quem continua usando, por semana de cadastro. Turmas com menos de 10 pessoas ficam ocultas.",
  cohortCaption: "Ativos depois de N semanas",
  cohortWeek: "Semana de cadastro",
  cohortPeople: "Pessoas",
  cohortColumn: (n: number) => `Semana ${n}`,
  cohortRow: (day: string) => `Semana de ${day}`,
  hidden: "oculto",
  underTen: "menos de 10",
  hiddenTip: "Turma com menos de 10 pessoas",
  future: "·",
  futureTip: (n: number) => `Ainda não chegou na semana ${n}`,
  cellTip: (day: string, n: number, share: string) =>
    `Semana de ${day}, semana ${n}: ${share} ativos`,
  disconnectedLabel: "Desconectaram o Gmail",
  deletedLabel: "Excluíram a conta",
  thisWeek: "nesta semana",
  reconnectLabel: "Precisam reconectar há 7+ dias",
  reconnectLine: "contas paradas sem aviso de saída",
  // D131, review point: new copy.
  testingNote: "Em modo de teste do Google, as autorizações vencem a cada 7 dias.",

  quality: "Qualidade da IA",
  qualityText: "Quanto a triagem acerta, segundo o que os usuários marcaram no período.",
  hitLabel: "Post-its certeiros",
  hitLine: (rejected: string, days: number) => `${rejected} rejeições em ${days} dias`,
  rescuedLabel: "Resgatados de Ignorados",
  rescuedLine: "a cada 1.000 e-mails ignorados",
  failedLabel: "Análises com falha",
  failedLine: "viraram o post-it cinza de erro",
  reasons: "Motivos das rejeições",
  reasonTip: (label: string, count: string, total: string) =>
    `${label}: ${count} de ${total} motivos marcados`,
  providers: "Por provedor de IA",
  providerColumns: ["Provedor", "Usuários", "Análises com falha", "Post-its certeiros"],
  others: "Outros",
  othersHidden: "Outros (menos de 10 usuários)",
  noProviders: "Nenhum provedor conectado.",

  value: "Valor entregue",
  valueText: "O que o Pinbox fez pelos usuários ativos no período.",
  savedLabel: "Tempo de volta por usuário",
  savedLine: "mediana por semana, entre os ativos",
  answeredLabel: "Aguardando respondidos",
  answeredLine: "conversas que tiveram retorno",
  replyLabel: "Tempo de resposta",
  replyLine: "média, para responderem os usuários",

  operations: "Operação",
  operationsText: "Agora, ou nas últimas 24 horas.",
  capLabel: "Pessoas que já autorizaram o app, no limite do Google",
  capValue: (n: string, cap: string) => `${n} de ${cap}`,
  capUntil: "até a verificação do app pelo Google",
  capAria: (n: string, cap: string) => `Autorizações: ${n} de ${cap}`,
  capRule:
    "O Google conta todas as autorizações desde o início do projeto, e a conta não volta a zero quando alguém sai. Acima de 80, a faixa fica laranja; em 100, novos cadastros param até a verificação terminar.",
  syncLabel: "Atraso da sincronização",
  syncLine: (p95: string) => `mediana · ${p95} no pior 5%`,
  syncEmpty: "nenhuma mensagem nas últimas 24 h",
  queueLabel: "Fila de análise",
  queueLine: "conversas esperando agora",
  failedJobsLabel: "Tarefas com falha",
  failedJobsLine: "nas últimas 24 h",
  gmailLabel: "Erros da API do Gmail",
  gmailLine: (quota: string) => `das chamadas · ${quota} da cota usada`,
  tokensLabel: "Tokens por usuário ativo",
  tokensLine: "por dia, somando os provedores",
  analysisLabel: "Tempo da análise",
  analysisLine: "mediana por conversa",

  footer:
    "Esta página não mostra nomes, e-mails nem o conteúdo das caixas. Para atender um usuário, use",
} as const;
