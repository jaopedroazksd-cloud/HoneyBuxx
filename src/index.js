
require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle
} = require("discord.js");

const Database = require("better-sqlite3");
const express = require("express");
const fs = require("node:fs");
const path = require("node:path");

const required = ["DISCORD_TOKEN", "CLIENT_ID", "GUILD_ID"];

for (const key of required) {
  if (!process.env[key]) {
    console.error("Variável obrigatória ausente:", key);
    process.exit(1);
  }
}

const STAFF_ROLES = (
  process.env.STAFF_ROLE_IDS ||
  "1497717540095267010,1510363926712549398"
).split(",").map(x => x.trim()).filter(Boolean);

const LOG_CHANNEL_ID =
  process.env.LOG_CHANNEL_ID || "1524511727700414645";

const DATA_DIR =
  process.env.DATA_DIR || path.join(process.cwd(), "data");

const TRANSCRIPT_DIR =
  process.env.TRANSCRIPT_DIR || path.join(DATA_DIR, "transcripts");

fs.mkdirSync(TRANSCRIPT_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, "honeybuxx.sqlite"));
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS tickets (
  channel_id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  opener_id TEXT NOT NULL,
  category TEXT NOT NULL,
  claimed_by TEXT,
  opened_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  guild_id TEXT PRIMARY KEY,
  panel_channel_id TEXT
);
`);

const insertTicket = db.prepare(
  "INSERT INTO tickets(channel_id,guild_id,opener_id,category,opened_at) VALUES(?,?,?,?,?)"
);

const getTicket = db.prepare(
  "SELECT * FROM tickets WHERE channel_id=?"
);

const claimTicket = db.prepare(
  "UPDATE tickets SET claimed_by=? WHERE channel_id=? AND claimed_by IS NULL"
);

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ],
  partials: [Partials.Channel, Partials.Message]
});

// Emojis personalizados do HoneyBuxx
const EMOJIS = {
  arrow: "<:pe_pink_arrow_right66:1576036004173848768>",
  clipboard: "<:prancheta:1576033156572913665>",
  staff: "<:exostaffblack:1576032121955295235>",
  ticket: "<:riverticket:1576040033088180414>"
};

const panelText = `# 𓏵‎﹒<:emoji_71:1576024135325327360> ꪫ﹒  Ticket Suporte  ﹒≧◡≦﹕
**﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒

﹒ৎ<a:piupiu:1571513786962288741> ﹒  abra este ticket somente para os seguintes casos abaixo ﹒╰╮﹒ <a:honey:1571513900891906109>

<:bollwhite:1524528747318083606>   Parceria
<:bollwhite:1524528747318083606>   Denúncia
<:bollwhite:1524528747318083606>   Charla com a staff

﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ ﹒ **`;

function isStaff(member) {
  return Boolean(
    member?.roles?.cache?.some(role => STAFF_ROLES.includes(role.id))
  );
}

function safeName(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 18) || "membro";
}

function ticketButtons(claimed) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("ticket_claim")
      .setLabel("Assumir Ticket")
      .setEmoji(EMOJIS.ticket)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(Boolean(claimed)),

    new ButtonBuilder()
      .setCustomId("ticket_notify")
      .setLabel("Notificar")
      .setStyle(ButtonStyle.Primary),

    new ButtonBuilder()
      .setCustomId("ticket_close")
      .setLabel("Encerrar Ticket")
      .setStyle(ButtonStyle.Danger)
  );
}

function staffMenu() {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("staff_panel")
      .setPlaceholder("Painel Staff")
      .addOptions(
        {
          label: "Adicionar Membro",
          description: "Adicione um usuário ao ticket",
          value: "add_member",
          emoji: "👤"
        },
        {
          label: "Criar Call",
          description: "Crie um canal de voz para o atendimento",
          value: "create_call",
          emoji: "🔊"
        },
        {
          label: "Pedir Ajuda",
          description: "Solicite ajuda de outros staffs",
          value: "ask_help",
          emoji: "🆘"
        },
        {
          label: "Renomear Ticket",
          description: "Altere o nome do ticket",
          value: "rename",
          emoji: "✏️"
        },
        {
          label: "Definir Prioridade",
          description: "Defina a prioridade e o assunto",
          value: "priority",
          emoji: "🚦"
        }
      )
  );
}

function memberMenu() {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId("member_panel")
      .setPlaceholder("Painel Membro")
      .addOptions(
        {
          label: "Adicionar Participante",
          description: "Convide alguém para o ticket",
          value: "add_member",
          emoji: "➕"
        },
        {
          label: "Chamar Atendente",
          description: "Notifique o staff que assumiu seu ticket",
          value: "call_staff",
          emoji: "📢"
        }
      )
  );
}

async function sendTranscript(channel, ticket, closedBy) {
  const messages = [];
  let before;

  for (let page = 0; page < 20; page++) {
    const batch = await channel.messages.fetch({
      limit: 100,
      ...(before ? { before } : {})
    });

    if (!batch.size) break;

    messages.push(...batch.values());
    before = batch.last().id;

    if (batch.size < 100) break;
  }

  messages.sort((a, b) => a.createdTimestamp - b.createdTimestamp);

  const esc = s =>
    String(s ?? "").replace(/[&<>"]/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;"
    }[c]));

  const body = messages.map(m => {
    const files = [...m.attachments.values()]
      .map(a =>
        `<p><a href="${esc(a.url)}">${esc(a.name || "Anexo")}</a></p>`
      )
      .join("");

    const embeds = m.embeds
      .map(e =>
        `<p><em>Embed: ${esc(e.title || e.description || "conteúdo incorporado")}</em></p>`
      )
      .join("");

    return `<article><b>${esc(m.author?.tag || "Usuário")}</b> <small>${new Date(m.createdTimestamp).toLocaleString("pt-BR")}</small><p>${esc(m.content).replace(/\n/g, "<br>")}</p>${files}${embeds}</article>`;
  }).join("\n");

  const html = `<!doctype html>
<html lang="pt-BR">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Transcript ${esc(channel.name)}</title>
<style>
body {
  font: 15px system-ui;
  background: #10131a;
  color: #e8eaf0;
  max-width: 900px;
  margin: 30px auto;
  padding: 0 16px;
}
article {
  background: #1c2230;
  border-radius: 12px;
  padding: 14px;
  margin: 12px 0;
  overflow-wrap: anywhere;
}
small { color: #aab2c5; }
a { color: #8bb8ff; }
</style>
<h1>HoneyBuxx · Transcript</h1>
<p>Canal: ${esc(channel.name)} · Aberto por: ${esc(ticket.opener_id)} · Fechado por: ${esc(closedBy)}</p>
${body}
</html>`;

  const filename = `${channel.id}.html`;

  fs.writeFileSync(
    path.join(TRANSCRIPT_DIR, filename),
    html
  );

  return filename;
}

async function closeTicket(interaction, ticket) {
  if (!isStaff(interaction.member)) {
    return interaction.reply({
      content: "Somente a equipe pode encerrar tickets.",
      ephemeral: true
    });
  }

  await interaction.deferReply({ ephemeral: true });

  try {
    const filename = await sendTranscript(
      interaction.channel,
      ticket,
      interaction.user.id
    );

    const logChannel = await interaction.guild.channels
      .fetch(LOG_CHANNEL_ID)
      .catch(() => null);

    if (!logChannel?.isTextBased()) {
      throw new Error("Canal de logs não encontrado ou sem acesso.");
    }

    const opener = await client.users
      .fetch(ticket.opener_id)
      .catch(() => null);

    const assigned = ticket.claimed_by
      ? await client.users.fetch(ticket.claimed_by).catch(() => null)
      : null;

    // Normaliza o domínio: adiciona https:// se estiver faltando.
    let base = (process.env.TRANSCRIPT_BASE_URL || "").trim();

    if (base && !/^https?:\/\//i.test(base)) {
      base = `https://${base}`;
    }

    base = base.replace(/\/+$/, "");

    const transcriptUrl = base
      ? `${base}/transcripts/${encodeURIComponent(filename)}`
      : null;

    const embed = new EmbedBuilder()
      .setColor(0x111111)
      .setTitle(`${EMOJIS.ticket} Ticket encerrado`)
      .addFields(
        {
          name: `${EMOJIS.arrow} Nome:`,
          value: `\`${interaction.channel.name}\``,
          inline: false
        },
        {
          name: `${EMOJIS.arrow} Aberto por:`,
          value: opener ? `${opener}` : `\`${ticket.opener_id}\``,
          inline: false
        },
        {
          name: `${EMOJIS.arrow} Assumido por:`,
          value: assigned
            ? `${EMOJIS.staff} ${assigned}`
            : "Não foi assumido",
          inline: false
        },
        {
          name: `${EMOJIS.arrow} Fechado por:`,
          value: `${interaction.user}`,
          inline: false
        },
        {
          name: `${EMOJIS.clipboard} Categoria:`,
          value: `\`${ticket.category}\``,
          inline: false
        }
      )
      .setFooter({
        text: "HoneyBuxx • Sistema de Tickets"
      })
      .setTimestamp();

    const row = new ActionRowBuilder();

    if (transcriptUrl) {
      row.addComponents(
        new ButtonBuilder()
          .setLabel("Ver Transcript")
          .setStyle(ButtonStyle.Link)
          .setURL(transcriptUrl)
      );
    } else {
      row.addComponents(
        new ButtonBuilder()
          .setLabel("Transcript salvo no servidor")
          .setStyle(ButtonStyle.Secondary)
          .setCustomId("transcript_saved")
          .setDisabled(true)
      );
    }

    await logChannel.send({
      embeds: [embed],
      components: [row]
    });

    await interaction.editReply(
      "Transcript gerado e registro enviado. O ticket será encerrado."
    );

    db.prepare("DELETE FROM tickets WHERE channel_id=?")
      .run(interaction.channel.id);

    setTimeout(() => {
      interaction.channel.delete("Ticket encerrado").catch(console.error);
    }, 2500);

  } catch (err) {
    console.error("Falha ao encerrar ticket:", err);

    await interaction.editReply(
      "Não consegui gerar o transcript ou enviar o log. O ticket foi mantido aberto para não perder a conversa."
    );
  }
}

const commands = [
  new SlashCommandBuilder()
    .setName("add")
    .setDescription("Adicionar o painel de tickets")
    .addSubcommand(s =>
      s.setName("ticket").setDescription("Publica o painel de suporte")
    ),

  new SlashCommandBuilder()
    .setName("ticket")
    .setDescription("Gerenciar ticket")
    .addSubcommand(s =>
      s.setName("close").setDescription("Encerrar este ticket")
    )
];

async function registerCommands() {
  const rest = new REST({ version: "10" })
    .setToken(process.env.DISCORD_TOKEN);

  await rest.put(
    Routes.applicationGuildCommands(
      process.env.CLIENT_ID,
      process.env.GUILD_ID
    ),
    { body: commands.map(c => c.toJSON()) }
  );

  console.log("Comandos slash registrados.");
}

client.once("ready", () => {
  console.log(`HoneyBuxx online como ${client.user.tag}`);
});

client.on("interactionCreate", async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      if (
        interaction.commandName === "add" &&
        interaction.options.getSubcommand() === "ticket"
      ) {
        if (
          !isStaff(interaction.member) &&
          interaction.user.id !== interaction.guild.ownerId
        ) {
          return interaction.reply({
            content: "Você não tem permissão para publicar o painel.",
            ephemeral: true
          });
        }

        const row = new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId("open_ticket")
            .setPlaceholder("Selecione o tipo de atendimento")
            .addOptions(
              {
                label: "Parceria",
                value: "Parceria",
                emoji: "<:emoji_31:1571514640759001169>"
              },
              {
                label: "Denúncia",
                value: "Denúncia",
                emoji: "🚨"
              },
              {
                label: "Charla com a staff",
                value: "Charla com a staff",
                emoji: "💬"
              }
            )
        );

        await interaction.channel.send({
          content: panelText,
          components: [row]
        });

        return interaction.reply({
          content: "Painel de tickets publicado!",
          ephemeral: true
        });
      }

      if (
        interaction.commandName === "ticket" &&
        interaction.options.getSubcommand() === "close"
      ) {
        const ticket = getTicket.get(interaction.channelId);

        if (!ticket) {
          return interaction.reply({
            content: "Este canal não é um ticket registrado.",
            ephemeral: true
          });
        }

        return closeTicket(interaction, ticket);
      }
    }

    if (
      interaction.isStringSelectMenu() &&
      interaction.customId === "open_ticket"
    ) {
      const existing = db.prepare(
        "SELECT channel_id FROM tickets WHERE guild_id=? AND opener_id=?"
      ).get(interaction.guildId, interaction.user.id);

      if (existing) {
        return interaction.reply({
          content: `Você já possui um ticket aberto: <#${existing.channel_id}>`,
          ephemeral: true
        });
      }

      await interaction.deferReply({ ephemeral: true });

      const category = interaction.values[0];

      const staffRoleObjects = await Promise.all(
        STAFF_ROLES.map(id =>
          interaction.guild.roles.fetch(id).catch(() => null)
        )
      );

      const missingRoles = STAFF_ROLES.filter(
        (_, index) => !staffRoleObjects[index]
      );

      if (missingRoles.length) {
        console.error("Cargos não encontrados neste servidor:", missingRoles);

        return interaction.editReply({
          content: `Não encontrei estes cargos neste servidor: ${missingRoles.join(", ")}. Confira os IDs no Railway.`
        });
      }

      const channel = await interaction.guild.channels.create({
        name: `${safeName(category)}・${safeName(interaction.user.username)}・${interaction.user.id.slice(-5)}`,
        type: ChannelType.GuildText,
        permissionOverwrites: [
          {
            id: interaction.guild.id,
            deny: [PermissionFlagsBits.ViewChannel]
          },
          {
            id: interaction.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.AttachFiles
            ]
          },
          ...staffRoleObjects.map(role => ({
            id: role.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.ManageMessages
            ]
          }))
        ]
      });

      insertTicket.run(
        channel.id,
        interaction.guildId,
        interaction.user.id,
        category,
        new Date().toISOString()
      );

      // Administrador e Suporte aparecem juntos dentro dos spoilers.
      const intro =
        "||<@&1510363926712549398> <@&1576252065812848841>||\n" +
        "**Nossa equipe foi notificada e em breve alguém irá assumir seu atendimento.**\n" +
        "Para que possamos ajudá-lo da melhor forma, por favor, **Diga o motivo ao qual você abriu o ticket**";

      await channel.send({
        content: intro,
        allowedMentions: {
          roles: ["1510363926712549398", "1576252065812848841"]
        },
        components: [
          ticketButtons(false),
          staffMenu(),
          memberMenu()
        ]
      });

      await interaction.editReply(
        `Seu ticket foi criado: ${channel}`
      );
    }

    if (interaction.isButton()) {
      const ticket = getTicket.get(interaction.channelId);

      if (!ticket && interaction.customId !== "transcript_saved") {
        return interaction.reply({
          content: "Ticket não encontrado.",
          ephemeral: true
        });
      }

      if (interaction.customId === "ticket_claim") {
        if (!isStaff(interaction.member)) {
          return interaction.reply({
            content: "Apenas a equipe pode assumir tickets.",
            ephemeral: true
          });
        }

        const changed = claimTicket.run(
          interaction.user.id,
          interaction.channelId
        ).changes;

        if (!changed) {
          const current = getTicket.get(interaction.channelId);

          const staff = current?.claimed_by
            ? await client.users.fetch(current.claimed_by).catch(() => null)
            : null;

          return interaction.reply({
            content: `Esse ticket já foi assumido pelo Staff \`${staff?.tag || current?.claimed_by || "outro atendente"}\` ❌`,
            ephemeral: true
          });
        }

        await interaction.update({
          components: [
            ticketButtons(true),
            staffMenu(),
            memberMenu()
          ]
        });

        const opener = await client.users
          .fetch(ticket.opener_id)
          .catch(() => null);

        const claimedEmbed = new EmbedBuilder()
          .setColor(0x111111)
          .setDescription(
            "### Ticket Assumido\n" +
            "────────────────────────\n\n" +
            `${EMOJIS.clipboard} **Atendente:** ${interaction.user}\n` +
            `${EMOJIS.ticket} **Ticket:** \`${ticket.category}\`\n\n` +
            `${opener || `<@${ticket.opener_id}>`} agora o ticket está em andamento.`
          )
          .setFooter({
            text: "HoneyBuxx • Sistema de Tickets",
            iconURL: interaction.guild.iconURL({ size: 128 }) || undefined
          })
          .setTimestamp();

        return interaction.channel.send({
          embeds: [claimedEmbed]
        });
      }

      if (interaction.customId === "ticket_notify") {
        if (
          interaction.user.id !== ticket.opener_id &&
          !isStaff(interaction.member)
        ) {
          return interaction.reply({
            content: "Somente participantes podem notificar a equipe.",
            ephemeral: true
          });
        }

        return interaction.reply({
          content: `Notificação enviada: ${STAFF_ROLES.map(id => `<@&${id}>`).join(" ")}`,
          allowedMentions: { roles: STAFF_ROLES },
          ephemeral: true
        });
      }

      if (interaction.customId === "ticket_close") {
        return closeTicket(interaction, ticket);
      }
    }

    if (
      interaction.isStringSelectMenu() &&
      ["staff_panel", "member_panel"].includes(interaction.customId)
    ) {
      const ticket = getTicket.get(interaction.channelId);

      if (!ticket) {
        return interaction.reply({
          content: "Ticket não encontrado.",
          ephemeral: true
        });
      }

      const action = interaction.values[0];

      if (
        interaction.customId === "staff_panel" &&
        !isStaff(interaction.member)
      ) {
        return interaction.reply({
          content: "Apenas a equipe pode usar esse painel.",
          ephemeral: true
        });
      }

      if (
        interaction.customId === "member_panel" &&
        interaction.user.id !== ticket.opener_id &&
        !isStaff(interaction.member)
      ) {
        return interaction.reply({
          content: "Você não participa deste ticket.",
          ephemeral: true
        });
      }

      if (action === "ask_help") {
        return interaction.reply({
          content: `Ajuda solicitada: ${STAFF_ROLES.map(id => `<@&${id}>`).join(" ")}`,
          allowedMentions: { roles: STAFF_ROLES }
        });
      }

      if (action === "call_staff") {
        if (ticket.claimed_by) {
          return interaction.reply({
            content: `Atendente chamado: <@${ticket.claimed_by}>`,
            allowedMentions: { users: [ticket.claimed_by] }
          });
        }

        return interaction.reply({
          content: `Atendente ainda não assumiu. ${STAFF_ROLES.map(id => `<@&${id}>`).join(" ")}`,
          allowedMentions: { roles: STAFF_ROLES }
        });
      }

      if (action === "create_call") {
        const voice = await interaction.guild.channels.create({
          name: `call-${safeName(interaction.channel.name)}`,
          type: ChannelType.GuildVoice,
          permissionOverwrites:
            interaction.channel.permissionOverwrites.cache.map(p => ({
              id: p.id,
              allow: p.allow.bitfield,
              deny: p.deny.bitfield
            }))
        });

        return interaction.reply({
          content: `Sala de voz criada: ${voice}`
        });
      }

      const modal = new ModalBuilder()
        .setCustomId(`ticket_modal_${action}`)
        .setTitle(
          action === "rename"
            ? "Renomear Ticket"
            : action === "priority"
              ? "Definir Prioridade"
              : "Adicionar Participante"
        );

      const input = new TextInputBuilder()
        .setCustomId("value")
        .setLabel(
          action === "rename"
            ? "Novo nome do canal"
            : action === "priority"
              ? "Prioridade e assunto"
              : "ID do usuário"
        )
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(80);

      modal.addComponents(
        new ActionRowBuilder().addComponents(input)
      );

      return interaction.showModal(modal);
    }

    if (
      interaction.isModalSubmit() &&
      interaction.customId.startsWith("ticket_modal_")
    ) {
      const ticket = getTicket.get(interaction.channelId);

      if (!ticket) {
        return interaction.reply({
          content: "Ticket não encontrado.",
          ephemeral: true
        });
      }

      const action = interaction.customId.replace("ticket_modal_", "");
      const value = interaction.fields.getTextInputValue("value").trim();

      if (action === "rename") {
        if (!isStaff(interaction.member)) {
          return interaction.reply({
            content: "Apenas a equipe pode renomear.",
            ephemeral: true
          });
        }

        await interaction.channel.setName(safeName(value));

        return interaction.reply({
          content: "Canal renomeado.",
          ephemeral: true
        });
      }

      if (action === "priority") {
        if (!isStaff(interaction.member)) {
          return interaction.reply({
            content: "Apenas a equipe pode definir prioridade.",
            ephemeral: true
          });
        }

        await interaction.channel.send(
          `🚦 **Prioridade/assunto:** ${value}`
        );

        return interaction.reply({
          content: "Prioridade registrada.",
          ephemeral: true
        });
      }

      if (action === "add_member") {
        const id = value.replace(/\D/g, "");

        const member = await interaction.guild.members
          .fetch(id)
          .catch(() => null);

        if (!member) {
          return interaction.reply({
            content: "Não encontrei esse usuário. Confira o ID.",
            ephemeral: true
          });
        }

        await interaction.channel.permissionOverwrites.edit(member.id, {
          ViewChannel: true,
          SendMessages: true,
          ReadMessageHistory: true,
          AttachFiles: true
        });

        return interaction.reply({
          content: `${member} foi adicionado ao ticket.`
        });
      }
    }
  } catch (error) {
    console.error("Erro em interação:", error);

    const payload = {
      content: "Ocorreu um erro ao executar essa ação. Confira as permissões do bot e tente novamente.",
      ephemeral: true
    };

    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(payload).catch(() => {});
    } else {
      await interaction.reply(payload).catch(() => {});
    }
  }
});

const app = express();

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    bot: client.isReady()
  });
});

app.use("/transcripts", express.static(TRANSCRIPT_DIR));

const port = Number(process.env.PORT || 3000);

app.listen(port, "0.0.0.0", () => {
  console.log("Health/transcripts server na porta", port);
});

registerCommands()
  .then(() => client.login(process.env.DISCORD_TOKEN))
  .catch(err => {
    console.error("Falha ao iniciar:", err);
    process.exit(1);
  });
