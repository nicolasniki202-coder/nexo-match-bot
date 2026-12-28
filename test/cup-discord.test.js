const { test } = require("node:test");
const assert = require("node:assert/strict");
process.env.DATABASE_URL = "postgres://test:test@localhost:5432/test";
const { ChannelType, PermissionsBitField, PermissionFlagsBits, MessageFlags } = require("discord.js");
const { cupCommand } = require("../cup/commands");
const { ticketOverwrites, assertPrivate, applicationModal, panelPayload, ticketPayload, handleCupInteraction } = require("../cup/discord");

const guildId = "111111111111111111";
const cfg = { staffId: "222222222222222222", categoryId: "333333333333333333" };
const applicantId = "444444444444444444";
const botId = "555555555555555555";

function fakeChannel() {
  const overwrites = ticketOverwrites(guildId, applicantId, cfg.staffId, botId)
    .map(r => [r.id, {id:r.id, allow:new PermissionsBitField(r.allow || []),
      deny:new PermissionsBitField(r.deny || [])}]);
  return { type:ChannelType.GuildText, parentId:cfg.categoryId, permissionOverwrites:{cache:new Map(overwrites)} };
}

test("Discord.js serializuje komendy i oba formularze", () => {
  const command = cupCommand();
  assert.equal(command.name, "cup");
  assert.equal(command.options.length, 6);
  assert.equal(applicationModal("team").toJSON().components.length, 3);
  assert.equal(applicationModal("individual").toJSON().components.length, 5);
});

test("panel zamknięty domyślnie blokuje oba przyciski", () => {
  assert.ok(panelPayload(false).components[0].toJSON().components.every(c => c.disabled));
  assert.ok(panelPayload(true).components[0].toJSON().components.every(c => !c.disabled));
  assert.deepEqual(panelPayload(true).allowedMentions, { parse:[] });
});

test("jawne ACL blokują @everyone i dopuszczają tylko zgłaszającego, bota i obsługę", () => {
  const channel = fakeChannel();
  const map = channel.permissionOverwrites.cache;
  assert.equal(map.size, 4);
  assert.ok(map.get(guildId).deny.has(PermissionFlagsBits.ViewChannel));
  assert.ok(map.get(applicantId).allow.has(PermissionFlagsBits.ViewChannel));
  assert.ok(map.get(cfg.staffId).allow.has(PermissionFlagsBits.ViewChannel));
  assert.ok(map.get(botId).allow.has(PermissionFlagsBits.ViewChannel));
  assert.doesNotThrow(() => assertPrivate(channel,guildId,applicantId,cfg,botId));
});

test("bot odmawia publikacji prywatnego formularza przy dodatkowym dostępie do ticketu", () => {
  const channel = fakeChannel();
  channel.permissionOverwrites.cache.set("666666666666666666", {
    id:"666666666666666666", allow:new PermissionsBitField(PermissionFlagsBits.ViewChannel),
    deny:new PermissionsBitField()
  });
  assert.throws(() => assertPrivate(channel,guildId,applicantId,cfg,botId), /prywatności/);
});

test("bot odmawia publikacji bez odmowy widoczności dla @everyone", () => {
  const channel = fakeChannel();
  channel.permissionOverwrites.cache.get(guildId).deny = new PermissionsBitField();
  assert.throws(() => assertPrivate(channel,guildId,applicantId,cfg,botId), /prywatności/);
});

test("ticket pokazuje status i odpowiednie przyciski bez publicznych wzmianek", () => {
  const row = {id:"1", applicant_id:applicantId, kind:"individual", status:"pending",
    data:{nickname:"Gracz", steam:"76561197960265729", faceit:"", role:"", recruit:false}};
  const pending = ticketPayload(row);
  assert.equal(pending.components[0].toJSON().components.length, 3);
  assert.deepEqual(pending.allowedMentions, {parse:[]});
  assert.equal(ticketPayload({...row,status:"accepted"}).components[0].toJSON().components.length, 1);
  assert.equal(ticketPayload({...row,status:"rejected"}).components.length, 0);
});

test("moduł nie przechwytuje dotychczasowych komend MatchZy", async () => {
  const interaction = {isChatInputCommand:()=>true, commandName:"ping", isButton:()=>false, isModalSubmit:()=>false};
  assert.equal(await handleCupInteraction(interaction),false);
});

test("wyłączone CUP odpowiada prywatnie, bez połączenia z bazą", async () => {
  const old = process.env.CUP_ENABLED;
  process.env.CUP_ENABLED = "false";
  let reply;
  try {
    const interaction = {isChatInputCommand:()=>true, commandName:"cup", isButton:()=>false,
      isModalSubmit:()=>false, reply:async payload=>{reply=payload;}};
    assert.equal(await handleCupInteraction(interaction),true);
    assert.equal(reply.flags,MessageFlags.Ephemeral);
    assert.match(reply.content,/nie jest jeszcze włączony/);
  } finally {
    if (old === undefined) delete process.env.CUP_ENABLED; else process.env.CUP_ENABLED = old;
  }
});
