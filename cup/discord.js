const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder,
  MessageFlags, ModalBuilder, OverwriteType, PermissionFlagsBits,
  TextInputBuilder, TextInputStyle
} = require("discord.js");
const store = require("./store");
const { CupError, parseTeam, parseIndividual, registrationIds, canReview, plain, publicList } = require("./rules");

const PREFIX = "nexo-cup:";
const SAFE_MENTIONS = { parse: [] };
const COLORS = { pending: 0xf1c40f, accepted: 0x2ecc71, rejected: 0xe74c3c, withdrawn: 0x95a5a6 };
const LABELS = { pending: "🟡 Oczekuje na weryfikację", accepted: "🟢 Zaakceptowano", rejected: "🔴 Odrzucono", withdrawn: "⚪ Wycofano" };


function config() {
  if (process.env.CUP_ENABLED !== "true") throw new CupError("System zapisów CUP nie jest jeszcze włączony.");
  const cfg = {
    guildId: process.env.DISCORD_GUILD_ID,
    signupId: process.env.CUP_SIGNUP_CHANNEL_ID,
    categoryId: process.env.CUP_TICKET_CATEGORY_ID,
    listId: process.env.CUP_LIST_CHANNEL_ID,
    staffId: process.env.CUP_STAFF_ROLE_ID
  };
  if (Object.values(cfg).some(id => !/^\d{17,20}$/.test(id || "")) ||
      cfg.staffId === cfg.guildId || new Set([cfg.signupId, cfg.categoryId, cfg.listId]).size !== 3) {
    throw new CupError("Administrator musi uzupełnić poprawne identyfikatory CUP na Renderze.");
  }
  return cfg;
}

function rolesOf(interaction) {
  const roles = interaction.member?.roles;
  return Array.isArray(roles) ? roles : [...(roles?.cache?.keys() || [])];
}

function staff(interaction, cfg, applicantId = "") {
  return canReview({ ownerId: interaction.guild.ownerId, staffRoleId: cfg.staffId,
    userId: interaction.user.id, roleIds: rolesOf(interaction), applicantId });
}

function panelPayload(open) {
  return {
    embeds: [new EmbedBuilder()
      .setColor(0xe4b63c)
      .setTitle("🏆 NEXO COMMUNITY CUP #01")
      .setDescription(
        (open ? "🟢 **Zapisy otwarte**" : "🔴 **Zapisy zamknięte**") +
        "\n\nWybierz zgłoszenie drużynowe lub indywidualne. Formularz zostanie wysłany prywatnie, a bot utworzy ticket dla Ciebie i administracji." +
        "\n\n• Udział bezpłatny, format 5v5; 4 drużyny, do 2 rezerwowych." +
        "\n• Drużyna: kapitan zgłasza skład 5–7 graczy (w pierwszej kolejności siebie). Przygotuj SteamID64 i nick każdego zawodnika." +
        "\n• Indywidualnie: podaj SteamID64 i opcjonalnie FACEIT. Po akceptacji czekasz na przydział do składu." +
        "\n\nZgłaszając udział, akceptujesz regulamin. Kapitan musi mieć zgodę zawodników na zgłoszenie. Po zatwierdzeniu drużyny publiczne będą jej nazwa i nicki graczy, nie identyfikatory Steam ani profile FACEIT." +
        "\nNie podawaj haseł, tokenów ani kodów logowania.")
      .setFooter({ text: "NEXO ESPORTS | Prywatne zapisy" })],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(PREFIX + "apply:team").setLabel("Zgłoś drużynę").setEmoji("👥").setStyle(ButtonStyle.Primary).setDisabled(!open),
      new ButtonBuilder().setCustomId(PREFIX + "apply:individual").setLabel("Zgłoś się indywidualnie").setEmoji("👤").setStyle(ButtonStyle.Secondary).setDisabled(!open)
    )],
    allowedMentions: SAFE_MENTIONS
  };
}

function input(id, label, max, placeholder, required = true, paragraph = false) {
  return new ActionRowBuilder().addComponents(new TextInputBuilder()
    .setCustomId(id).setLabel(label).setMaxLength(max).setPlaceholder(placeholder)
    .setRequired(required).setStyle(paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short));
}

function applicationModal(kind) {
  const modal = new ModalBuilder().setCustomId(PREFIX + "form:" + kind)
    .setTitle(kind === "team" ? "NEXO CUP – zgłoszenie drużyny" : "NEXO CUP – zgłoszenie gracza");
  if (kind === "team") {
    modal.addComponents(
      input("name", "Nazwa drużyny", 40, "Nazwa drużyny"),
      input("roster", "5 graczy + maks. 2 rezerwowych", 700, "SteamID64 | nick (kapitan pierwszy, każdy gracz w osobnej linii)", true, true),
      input("consent", "Zgoda zawodników i regulamin (TAK)", 3, "TAK")
    );
  } else {
    modal.addComponents(
      input("nickname", "Nick w CS2", 40, "Twój nick"),
      input("steam", "SteamID64 lub numeryczny link Steam", 100, "17 cyfr lub steamcommunity.com/profiles/..."),
      input("faceit", "FACEIT (profil i poziom, opcjonalnie)", 100, "Link lub nick i poziom", false),
      input("role", "Preferowana rola (opcjonalnie)", 40, "np. IGL, AWP, Entry", false),
      input("recruit", "Rekrutacja do NEXO? (TAK/NIE)", 3, "TAK albo NIE")
    );
  }
  return modal;
}

async function resolveChannels(guild, cfg) {
  const [signup, list, category, role] = await Promise.all([
    guild.channels.fetch(cfg.signupId), guild.channels.fetch(cfg.listId),
    guild.channels.fetch(cfg.categoryId), guild.roles.fetch(cfg.staffId)
  ]);
  if (signup?.type !== ChannelType.GuildText || list?.type !== ChannelType.GuildText ||
      category?.type !== ChannelType.GuildCategory || !role || role.id === guild.id) {
    throw new CupError("Sprawdź kanały zapisów, listy drużyn, kategorię ticketów i rolę obsługi CUP.");
  }
  const bot = guild.members.me || await guild.members.fetchMe();
  for (const channel of [signup, list]) {
    const permissions = channel.permissionsFor(bot);
    if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.EmbedLinks])) {
      throw new CupError("Bot nie ma uprawnień do panelu zapisów lub listy drużyn.");
    }
  }
  if (!category.permissionsFor(bot)?.has([...BASIC, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles])) {
    throw new CupError("Bot potrzebuje wyświetlania, zarządzania kanałami i uprawnieniami w kategorii ticketów.");
  }
  return { signup, list, category, role, bot };
}

const BASIC = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory];
function ticketOverwrites(guildId, userId, staffId, botId) {
  return [
    { id: guildId, type: OverwriteType.Role, deny: [PermissionFlagsBits.ViewChannel] },
    { id: staffId, type: OverwriteType.Role, allow: BASIC },
    { id: userId, type: OverwriteType.Member, allow: BASIC },
    { id: botId, type: OverwriteType.Member, allow: [...BASIC, PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles] }
  ];
}

// Refuse to post sensitive form data if the intended private ACL is not present.
function assertPrivate(channel, guildId, applicantId, cfg, botId) {
  const overwrites = channel.permissionOverwrites.cache;
  const everyone = overwrites.get(guildId);
  const allowed = new Set([cfg.staffId, applicantId, botId]);
  if (channel.type !== ChannelType.GuildText || channel.parentId !== cfg.categoryId ||
      !everyone?.deny.has(PermissionFlagsBits.ViewChannel) ||
      everyone.allow.has(PermissionFlagsBits.ViewChannel) ||
      [...overwrites.values()].some(entry => entry.allow.has(PermissionFlagsBits.ViewChannel) && !allowed.has(entry.id)) ||
      [...allowed].some(id => !overwrites.get(id)?.allow.has(PermissionFlagsBits.ViewChannel))) {
    throw new CupError("Nie można zagwarantować prywatności ticketu. Skontaktuj się z administracją.");
  }
}

function ticketPayload(row) {
  const data = row.data;
  const embed = new EmbedBuilder().setTitle("📋 Zgłoszenie CUP #" + row.id)
    .setColor(COLORS[row.status])
    .setDescription(LABELS[row.status] + "\nZgłaszający: <@" + row.applicant_id + ">")
    .setFooter({ text: "Dane prywatne — NEXO ESPORTS" });
  if (row.kind === "team") {
    embed.addFields(
      { name: "Drużyna", value: plain(data.name) },
      { name: "Skład (kapitan jako pierwszy)", value: data.players.map(p =>
        (p.reserve ? "Rezerwa: " : "") + plain(p.nickname) + " — " + p.steam).join("\n") }
    );
  } else {
    embed.addFields(
      { name: "Nick", value: plain(data.nickname) },
      { name: "SteamID64", value: data.steam },
      { name: "FACEIT", value: plain(data.faceit || "Nie podano") },
      { name: "Rola", value: plain(data.role || "Nie podano") },
      { name: "Rekrutacja NEXO", value: data.recruit ? "TAK" : "NIE" }
    );
  }
  const buttons = [];
  if (row.status === "pending") buttons.push(
    new ButtonBuilder().setCustomId(PREFIX + "review:accept:" + row.id).setLabel("Akceptuj").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(PREFIX + "review:reject:" + row.id).setLabel("Odrzuć").setStyle(ButtonStyle.Danger));
  if (["pending", "accepted"].includes(row.status)) buttons.push(
    new ButtonBuilder().setCustomId(PREFIX + "review:withdraw:" + row.id).setLabel("Wycofaj").setStyle(ButtonStyle.Secondary));
  return { embeds: [embed], components: buttons.length ? [new ActionRowBuilder().addComponents(...buttons)] : [], allowedMentions: SAFE_MENTIONS };
}

let publishQueue = Promise.resolve();
function serializePublish(fn) {
  const result = publishQueue.then(fn, fn);
  publishQueue = result.catch(() => {});
  return result;
}

async function upsertMessage(guild, channel, key, payload) {
  const state = await store.state(guild.id);
  if (state[key + "_channel"] === channel.id && state[key + "_message"]) {
    let old;
    try { old = await channel.messages.fetch(state[key + "_message"]); }
    catch (error) { if (Number(error.code) !== 10008) throw error; }
    if (old) {
      if (old.author.id !== guild.client.user.id) throw new CupError("Zapisana wiadomość nie należy do bota.");
      return old.edit(payload);
    }
  }
  const message = await channel.send(payload);
  await store.setMessage(guild.id, key, channel.id, message.id);
  return message;
}

async function publishPanel(guild, channels) {
  return serializePublish(async () => {
    const state = await store.state(guild.id);
    return upsertMessage(guild, channels.signup, "panel", panelPayload(state.registrations_open));
  });
}

async function publishList(guild, channels) {
  return serializePublish(async () => {
    const { teams, individualCount } = await store.accepted(guild.id);
    return upsertMessage(guild, channels.list, "list", {
      embeds: [new EmbedBuilder().setColor(0xe4b63c).setDescription(publicList(teams, individualCount))],
      allowedMentions: SAFE_MENTIONS
    });
  });
}

const submitting = new Set();
async function submit(interaction, cfg, kind) {
  // A modal opened earlier than the closing of registrations is checked again by the database.
  if (interaction.channelId !== cfg.signupId) throw new CupError("Użyj panelu na kanale zapisów.");
  const key = cfg.guildId + ":" + interaction.user.id;
  if (submitting.has(key)) throw new CupError("Twoje zgłoszenie jest już przetwarzane.");
  submitting.add(key);
  let channel;
  let row;
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const field = id => interaction.fields.getTextInputValue(id);
    let data;
    if (kind === "team") {
      if (field("consent").trim().toUpperCase() !== "TAK") throw new CupError("Potwierdź zgodę graczy i regulamin, wpisując TAK.");
      data = parseTeam({ name: field("name"), roster: field("roster") });
    } else {
      data = parseIndividual({ nickname: field("nickname"), steam: field("steam"),
        faceit: field("faceit"), role: field("role"), recruit: field("recruit") });
    }
    const settings = await store.state(cfg.guildId);
    if (!settings.registrations_open) throw new CupError("Zapisy są obecnie zamknięte.");
    const channels = await resolveChannels(interaction.guild, cfg);
    channel = await interaction.guild.channels.create({
      name: "cup-zgloszenie-" + interaction.user.id.slice(-6),
      type: ChannelType.GuildText,
      parent: channels.category.id,
      permissionOverwrites: ticketOverwrites(cfg.guildId, interaction.user.id, cfg.staffId, channels.bot.id),
      reason: "Prywatne zgłoszenie NEXO Community Cup"
    });
    assertPrivate(channel, cfg.guildId, interaction.user.id, cfg, channels.bot.id);
    row = await store.create({ guildId: cfg.guildId, applicantId: interaction.user.id,
      channelId: channel.id, kind, data, steamIds: registrationIds(kind, data) });
    try {
      await channel.send({ ...ticketPayload(row), content: "<@&" + cfg.staffId + "> Nowe zgłoszenie. " +
        "Decyzję podejmie administracja. Zgłaszający może wycofać oczekujące zgłoszenie.",
        allowedMentions: { parse: [], roles: [cfg.staffId] } });
    } catch (error) {
      console.error("CUP: nie udało się opublikować panelu ticketu", error.code || error.name);
      await interaction.editReply("Zgłoszenie zapisano: <#" + channel.id + ">. Panel decyzji wymaga odświeżenia przez administrację (/cup ticket).");
      return;
    }
    await interaction.editReply("✅ Zgłoszenie przyjęte do weryfikacji. Twój prywatny ticket: <#" + channel.id + ">.");
  } catch (error) {
    if (channel && !row) {
      // If the database outcome is uncertain, preserve the private channel for recovery rather than delete a valid ticket.
      let safeToDelete = error instanceof CupError;
      try { safeToDelete = !(await store.getByChannel(cfg.guildId, channel.id)); } catch {}
      if (safeToDelete) await channel.delete("Nie utworzono zgłoszenia CUP").catch(() => {});
    }
    throw error;
  } finally { submitting.delete(key); }
}

async function review(interaction, cfg, action, id) {
  if (!["accept", "reject", "withdraw"].includes(action) || !/^\d+$/.test(id)) throw new CupError("Nieprawidłowa operacja.");
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const row = await store.getByChannel(cfg.guildId, interaction.channelId);
  if (!row || String(row.id) !== id) throw new CupError("Nie znaleziono zgłoszenia w tym tickecie.");
  const isReviewer = staff(interaction, cfg, row.applicant_id);
  if (!isReviewer && !(action === "withdraw" && interaction.user.id === row.applicant_id)) {
    throw new CupError("Tylko uprawniona administracja może rozpatrywać cudze zgłoszenia.");
  }
  const channels = await resolveChannels(interaction.guild, cfg);
  assertPrivate(interaction.channel, cfg.guildId, row.applicant_id, cfg, channels.bot.id);
  const updated = await store.decide({ guildId: cfg.guildId, channelId: interaction.channelId,
    id, userId: interaction.user.id, action, isReviewer });
  const results = await Promise.allSettled([
    interaction.message.edit(ticketPayload(updated)),
    interaction.channel.send({ content: "<@" + row.applicant_id + "> Status zgłoszenia: " + LABELS[updated.status],
      allowedMentions: { parse: [], users: [row.applicant_id] } }),
    publishList(interaction.guild, channels)
  ]);
  const errors = results.filter(r => r.status === "rejected");
  if (errors.length) console.error("CUP: status zapisany, ale aktualizacja widoków nie powiodła się", errors.map(r => r.reason?.code || r.reason?.name));
  await interaction.editReply(LABELS[updated.status] +
    (errors.length ? ". Zapisano w bazie, ale jeden z widoków wymaga odświeżenia: /cup lista lub /cup ticket." : ". Lista została odświeżona."));
}

async function adminCommand(interaction, cfg) {
  if (!staff(interaction, cfg)) throw new CupError("Ta komenda jest przeznaczona dla administracji CUP.");
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const sub = interaction.options.getSubcommand();
  const channels = await resolveChannels(interaction.guild, cfg);
  if (sub === "ticket" || sub === "usun-ticket") {
    const row = await store.getByChannel(cfg.guildId, interaction.channelId);
    if (!row) throw new CupError("Użyj tej komendy wewnątrz ticketu CUP.");
    assertPrivate(interaction.channel, cfg.guildId, row.applicant_id, cfg, channels.bot.id);
    if (sub === "usun-ticket") {
      if (row.status === "pending") throw new CupError("Najpierw rozpatrz lub wycofaj zgłoszenie.");
      await interaction.editReply("Usuwam zakończony ticket. Zgłoszenie pozostaje zapisane w bazie.");
      await interaction.channel.delete("Zakończony ticket CUP");
      return;
    }
    await interaction.channel.send(ticketPayload(row));
    await interaction.editReply("Panel decyzji odświeżony.");
    return;
  }
  if (sub === "otworz" || sub === "zamknij") await store.setOpen(cfg.guildId, sub === "otworz");
  if (sub !== "lista") await publishPanel(interaction.guild, channels);
  await publishList(interaction.guild, channels);
  await interaction.editReply("✅ Panel zapisów i/lub lista drużyn zostały odświeżone.");
}

async function handleCupInteraction(interaction) {
  const command = interaction.isChatInputCommand() && interaction.commandName === "cup";
  const component = (interaction.isButton() || interaction.isModalSubmit()) &&
    interaction.customId.startsWith(PREFIX);
  if (!command && !component) return false;
  try {
    const cfg = config();
    if (!interaction.inGuild() || interaction.guildId !== cfg.guildId) throw new CupError("Ta funkcja jest dostępna tylko na serwerze NEXO.");
    if (command) await adminCommand(interaction, cfg);
    else {
      const [type, action, id] = interaction.customId.slice(PREFIX.length).split(":");
      if (type === "apply" && interaction.isButton() && ["team","individual"].includes(action)) {
        if (interaction.channelId !== cfg.signupId) throw new CupError("Użyj panelu na kanale zapisów.");
        await interaction.showModal(applicationModal(action));
      } else if (type === "form" && interaction.isModalSubmit() && ["team","individual"].includes(action)) {
        await submit(interaction, cfg, action);
      } else if (type === "review" && interaction.isButton()) {
        await review(interaction, cfg, action, id);
      } else throw new CupError("Nieprawidłowy przycisk lub formularz.");
    }
  } catch (error) {
    if (!(error instanceof CupError)) console.error("CUP: błąd obsługi", error.code || error.name);
    const message = error instanceof CupError ? error.message : "Wystąpił błąd systemu CUP. Poinformuj administrację.";
    try {
      if (interaction.deferred && !interaction.replied) await interaction.editReply(message);
      else if (interaction.replied) await interaction.followUp({ content: message, flags: MessageFlags.Ephemeral });
      else await interaction.reply({ content: message, flags: MessageFlags.Ephemeral });
    } catch {}
  }
  return true;
}

module.exports = { handleCupInteraction, ticketOverwrites, assertPrivate, applicationModal, panelPayload, ticketPayload };
