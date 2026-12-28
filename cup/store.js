const { pool } = require("../database");
const { CUP_KEY, MAX_TEAMS, CupError, checkTransition } = require("./rules");

let initializing;
async function initialize() {
  if (!initializing) {
    initializing = pool.query(`
      CREATE TABLE IF NOT EXISTS cup_registrations (
        id BIGSERIAL PRIMARY KEY,
        guild_id TEXT NOT NULL,
        cup_key TEXT NOT NULL,
        applicant_id TEXT NOT NULL,
        channel_id TEXT UNIQUE NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('team', 'individual')),
        data JSONB NOT NULL,
        steam_ids TEXT[] NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn')),
        reviewed_by TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS cup_state (
        guild_id TEXT NOT NULL,
        cup_key TEXT NOT NULL,
        registrations_open BOOLEAN NOT NULL DEFAULT FALSE,
        panel_channel TEXT,
        panel_message TEXT,
        list_channel TEXT,
        list_message TEXT,
        PRIMARY KEY (guild_id, cup_key)
      );
    `).catch(error => { initializing = undefined; throw error; });
  }
  await initializing;
}

async function ensureState(db, guildId) {
  await db.query("INSERT INTO cup_state (guild_id, cup_key) VALUES ($1, $2) ON CONFLICT DO NOTHING", [guildId, CUP_KEY]);
}

async function transaction(fn) {
  await initialize();
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    // All reservations and approval decisions are serialized, including parallel submissions.
    await db.query("LOCK TABLE cup_registrations IN SHARE ROW EXCLUSIVE MODE");
    const result = await fn(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { db.release(); }
}

async function state(guildId) {
  await initialize();
  await ensureState(pool, guildId);
  return (await pool.query("SELECT * FROM cup_state WHERE guild_id=$1 AND cup_key=$2", [guildId, CUP_KEY])).rows[0];
}

async function setOpen(guildId, open) {
  return transaction(async db => {
    await ensureState(db, guildId);
    await db.query("UPDATE cup_state SET registrations_open=$3 WHERE guild_id=$1 AND cup_key=$2", [guildId, CUP_KEY, open]);
  });
}

async function setMessage(guildId, kind, channelId, messageId) {
  const columns = kind === "panel" ? ["panel_channel", "panel_message"] : ["list_channel", "list_message"];
  await initialize();
  await ensureState(pool, guildId);
  await pool.query(`UPDATE cup_state SET ${columns[0]}=$3, ${columns[1]}=$4 WHERE guild_id=$1 AND cup_key=$2`, [guildId, CUP_KEY, channelId, messageId]);
}

async function create({ guildId, applicantId, channelId, kind, data, steamIds }) {
  return transaction(async db => {
    await ensureState(db, guildId);
    const settings = (await db.query("SELECT registrations_open FROM cup_state WHERE guild_id=$1 AND cup_key=$2", [guildId, CUP_KEY])).rows[0];
    if (!settings.registrations_open) throw new CupError("Zapisy są obecnie zamknięte.");
    const duplicates = await db.query(
      `SELECT channel_id, applicant_id FROM cup_registrations
       WHERE guild_id=$1 AND cup_key=$2 AND status IN ('pending','accepted')
         AND (applicant_id=$3 OR steam_ids && $4::text[])
       LIMIT 1`, [guildId, CUP_KEY, applicantId, steamIds]);
    if (duplicates.rowCount) {
      const own = duplicates.rows[0].applicant_id === applicantId;
      throw new CupError(own
        ? "Masz już aktywne zgłoszenie. Otwórz swój istniejący ticket lub skontaktuj się z administracją."
        : "Co najmniej jeden SteamID znajduje się w aktywnym zgłoszeniu. Skontaktuj się z administracją.");
    }
    const result = await db.query(
      `INSERT INTO cup_registrations (guild_id,cup_key,applicant_id,channel_id,kind,data,steam_ids)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [guildId, CUP_KEY, applicantId, channelId, kind, data, steamIds]);
    return result.rows[0];
  });
}

async function getByChannel(guildId, channelId) {
  await initialize();
  return (await pool.query("SELECT * FROM cup_registrations WHERE guild_id=$1 AND cup_key=$2 AND channel_id=$3", [guildId, CUP_KEY, channelId])).rows[0];
}

async function decide({ guildId, channelId, id, userId, action, isReviewer }) {
  return transaction(async db => {
    const row = (await db.query(
      "SELECT * FROM cup_registrations WHERE guild_id=$1 AND cup_key=$2 AND channel_id=$3 AND id=$4 FOR UPDATE",
      [guildId, CUP_KEY, channelId, id])).rows[0];
    if (!row) throw new CupError("Nie znaleziono zgłoszenia.");
    const isApplicant = row.applicant_id === userId;
    if (!checkTransition(row.status, action, isApplicant, isReviewer && !isApplicant)) {
      throw new CupError("Nie masz uprawnień do tej operacji lub status został już zmieniony.");
    }
    if (action === "accept" && row.kind === "team") {
      const count = (await db.query("SELECT COUNT(*)::int AS count FROM cup_registrations WHERE guild_id=$1 AND cup_key=$2 AND kind='team' AND status='accepted'", [guildId, CUP_KEY])).rows[0].count;
      if (count >= MAX_TEAMS) throw new CupError("Limit czterech zatwierdzonych drużyn został osiągnięty.");
      const duplicateName = await db.query(
        "SELECT id FROM cup_registrations WHERE guild_id=$1 AND cup_key=$2 AND kind='team' AND status='accepted' AND LOWER(data->>'name')=LOWER($3) LIMIT 1",
        [guildId, CUP_KEY, row.data.name]);
      if (duplicateName.rowCount) throw new CupError("Drużyna o tej nazwie jest już zatwierdzona.");
    }
    const status = { accept:"accepted", reject:"rejected", withdraw:"withdrawn" }[action];
    return (await db.query(
      "UPDATE cup_registrations SET status=$2, reviewed_by=$3, updated_at=NOW() WHERE id=$1 RETURNING *",
      [id, status, userId])).rows[0];
  });
}

async function accepted(guildId) {
  await initialize();
  const rows = (await pool.query(
    "SELECT kind,data FROM cup_registrations WHERE guild_id=$1 AND cup_key=$2 AND status='accepted' ORDER BY updated_at,id",
    [guildId, CUP_KEY])).rows;
  return { teams: rows.filter(r => r.kind === "team"), individualCount: rows.filter(r => r.kind === "individual").length };
}

module.exports = { initialize, state, setOpen, setMessage, create, getByChannel, decide, accepted };
