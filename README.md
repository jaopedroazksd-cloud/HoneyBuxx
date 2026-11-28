# HoneyBuxx
Bot de tickets para Discord, feito com Node.js, Discord.js v14 e SQLite.

## Recursos
- Painel publicado por /add ticket com Parceria, Denúncia e Charla com a staff.
- Um ticket aberto por usuário por servidor.
- Canais privados no formato categoria・usuario・id.
- Assumir ticket com bloqueio para evitar dois atendentes.
- Notificação da equipe, painel Staff e painel Membro.
- Adicionar participante, criar call, pedir ajuda, renomear e definir prioridade.
- Encerramento restrito à equipe, transcript HTML e registro no canal de logs.
- Endpoint /health para verificar o serviço.

## Requisitos
Node.js 20 ou superior e um bot criado no Discord Developer Portal.

## Configuração
1. Faça o deploy deste repositório no Railway como serviço Node.js.
2. Configure as variáveis listadas em .env.example no painel do Railway.
3. No Discord Developer Portal, habilite o intent Message Content (necessário para transcript de mensagens) e convide o bot com permissões para gerenciar canais, visualizar canais, enviar mensagens, ler histórico, anexar arquivos e usar comandos de aplicação.
4. No Railway, crie um Volume montado em /app/data para manter o SQLite e os transcripts após reinicializações.
5. Gere um domínio público no Railway e configure TRANSCRIPT_BASE_URL com a URL HTTPS desse domínio.
6. Depois que o serviço iniciar, use /add ticket no canal em que deseja publicar o painel.

## Variáveis
- DISCORD_TOKEN: token do bot. Configure como variável secreta no Railway; nunca publique no GitHub.
- CLIENT_ID: ID da aplicação Discord.
- GUILD_ID: ID do servidor onde os comandos serão registrados.
- STAFF_ROLE_IDS: IDs dos cargos staff separados por vírgula.
- LOG_CHANNEL_ID: canal de logs de tickets.
- DATA_DIR: diretório persistente, recomendado /app/data.
- TRANSCRIPT_DIR: diretório dos transcripts, recomendado /app/data/transcripts.
- TRANSCRIPT_BASE_URL: domínio HTTPS do serviço Railway, sem barra no final.
- PORT: porta HTTP; Railway define automaticamente.

## Observações
O primeiro deploy não inicia corretamente até DISCORD_TOKEN, CLIENT_ID e GUILD_ID estarem configurados. O bot não inclui token no código. Se o canal de logs não estiver acessível, o ticket não será apagado e a falha será registrada no log do serviço.
