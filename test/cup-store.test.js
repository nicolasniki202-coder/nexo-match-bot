const { test } = require("node:test");
const assert = require("node:assert/strict");
let PGlite;
try { ({ PGlite } = require("@electric-sql/pglite")); } catch {}
const { parseTeam, parseIndividual, registrationIds } = require("../cup/rules");

test("PostgreSQL: zamknięte zapisy, powtórki, limit 4 drużyn, trwałość i decyzje", {skip: !PGlite && "Opcjonalnie: npm install --no-save @electric-sql/pglite"}, async () => {
  const engine = new PGlite();
  // Disposable PostgreSQL-compatible engine: never use the live Render database for this test.
  process.env.DATABASE_URL = "postgres://test:test@localhost:5432/test";
  const db = require("../database");
  const original = db.pool;
  const adapter = {
    async query(sql, params) {
      if (/CREATE TABLE IF NOT EXISTS cup_registrations/.test(sql)) {
        await engine.exec(sql);
        return { rows:[], rowCount:0 };
      }
      const result = await engine.query(sql, params || []);
      return { rows:result.rows, rowCount:result.rows.length };
    },
    async connect() { return { query:adapter.query, release(){} }; }
  };
  db.pool = adapter;
  const store = require("../cup/store");
  const guildId = "guild-test";
  const applicant = i => "applicant-" + i;
  const channel = i => "channel-" + i;
  const steam = n => String(76561197960265728n + BigInt(n));
  const teamData = i => parseTeam({ name:"Team " + i,
    roster:Array.from({length:5}, (_, j) => steam(i*10+j+1) + " | gracz " + j).join("\n") });
  const create = (i, data=teamData(i), kind="team") => store.create({
    guildId, applicantId:applicant(i), channelId:channel(i), kind, data,
    steamIds:registrationIds(kind,data)
  });
  const decide = (row, action, userId="admin", isReviewer=true) => store.decide({
    guildId, channelId:row.channel_id, id:String(row.id), userId, action, isReviewer
  });
  try {
    assert.equal((await store.state(guildId)).registrations_open,false);
    await assert.rejects(create(1), /zamknięte/);
    await store.setOpen(guildId,true);
    const first = await create(1);
    assert.equal(first.status,"pending");
    await assert.rejects(create(1), /aktywne zgłoszenie/);
    await assert.rejects(create(2, teamData(1)), /SteamID/);
    await assert.rejects(decide(first,"accept",first.applicant_id,true), /uprawnień/);
    await decide(first,"accept");
    for (let i=2;i<=4;i++) await decide(await create(i),"accept");
    const fifth = await create(5);
    await assert.rejects(decide(fifth,"accept"), /Limit czterech/);
    assert.equal((await store.accepted(guildId)).teams.length,4);
    await decide(first,"withdraw");
    await decide(fifth,"accept");
    assert.equal((await store.accepted(guildId)).teams.length,4);
    const individual = await create(20,parseIndividual({ nickname:"Tester",steam:steam(999),recruit:"NIE" }),"individual");
    await decide(individual,"accept");
    assert.equal((await store.accepted(guildId)).individualCount,1);
    await store.setOpen(guildId,false);
    await assert.rejects(create(6),/zamknięte/);
    await store.setMessage(guildId,"list","test-channel","test-message");
    const state = await store.state(guildId);
    assert.equal(state.list_message,"test-message");
    assert.equal((await store.getByChannel(guildId,fifth.channel_id)).status,"accepted");
    assert.equal((await store.getByChannel("other-guild",fifth.channel_id)),undefined);
  } finally {
    db.pool = original;
    await engine.close();
    await original.end();
  }
});
