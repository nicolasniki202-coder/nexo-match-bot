const CUP_KEY = "community-cup-01";
const MAX_TEAMS = 4;

class CupError extends Error {}

function requiredName(raw, label, max = 40) {
  const name = String(raw ?? "").trim();
  if (name.length < 2 || name.length > max || /[\r\n\x00-\x1f\x7f]/.test(name)) {
    throw new CupError(label + ": podaj od 2 do " + max + " znaków w jednej linii.");
  }
  return name;
}

function steamId(raw) {
  const value = String(raw ?? "").trim();
  const match = /^(?:(?:https?:\/\/)?steamcommunity\.com\/profiles\/)?(\d{17})\/?$/i.exec(value);
  if (!match || BigInt(match[1]) <= 76561197960265728n || BigInt(match[1]) > 76561202255233023n) {
    throw new CupError("Podaj SteamID64 (17 cyfr) lub link steamcommunity.com/profiles/SteamID64.");
  }
  return match[1];
}

function parseIndividual({ nickname, steam, faceit, role, recruit }) {
  const interest = String(recruit ?? "").trim().toUpperCase();
  if (!["TAK", "NIE"].includes(interest)) {
    throw new CupError("W polu rekrutacja wpisz TAK albo NIE.");
  }
  return {
    nickname: requiredName(nickname, "Nick"),
    steam: steamId(steam),
    faceit: String(faceit ?? "").trim().slice(0, 100),
    role: String(role ?? "").trim().slice(0, 40),
    recruit: interest === "TAK"
  };
}

function parseTeam({ name, roster }) {
  const teamName = requiredName(name, "Nazwa drużyny");
  const lines = String(roster ?? "").split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  if (lines.length < 5 || lines.length > 7) {
    throw new CupError("Wpisz 5 zawodników podstawowych i maksymalnie 2 rezerwowych, po jednym w linii.");
  }
  const players = lines.map((line, i) => {
    const parts = line.split("|");
    if (parts.length !== 2) throw new CupError("Linia " + (i + 1) + ": użyj formatu SteamID64 | nick.");
    return { steam: steamId(parts[0]), nickname: requiredName(parts[1], "Nick " + (i + 1)), reserve: i >= 5 };
  });
  const ids = players.map(p => p.steam);
  if (new Set(ids).size !== ids.length) {
    throw new CupError("Każdy zawodnik musi posiadać inny SteamID64.");
  }
  return { name: teamName, players };
}

function registrationIds(kind, data) {
  return kind === "team" ? data.players.map(p => p.steam) : [data.steam];
}

function canReview({ ownerId, staffRoleId, userId, roleIds = [], applicantId }) {
  return userId !== applicantId && (userId === ownerId || roleIds.includes(staffRoleId));
}

function checkTransition(status, action, isApplicant, isReviewer) {
  if (action === "accept" || action === "reject") {
    return status === "pending" && isReviewer;
  }
  if (action === "withdraw") {
    return (status === "pending" && (isApplicant || isReviewer)) || (status === "accepted" && isReviewer);
  }
  return false;
}

// Escape user-entered Markdown and neutralize actionable mentions in the public list.
function plain(value) {
  return String(value ?? "").replace(/[\\`*_~|>\[\]#]/g, "\\$&").replace(/@/g, "@\u200b").replace(/</g, "‹");
}

function publicList(teams, individualCount) {
  const lines = Array.from({ length: MAX_TEAMS }, (_, i) => {
    const team = teams[i];
    if (!team) return "**Drużyna #" + (i + 1) + "** — Wolne miejsce";
    const starters = team.data.players.filter(p => !p.reserve).map(p => plain(p.nickname));
    const reserves = team.data.players.filter(p => p.reserve).map(p => plain(p.nickname));
    return "**" + (i + 1) + ". " + plain(team.data.name) + "**\n" +
      starters.join(" • ") + (reserves.length ? "\nRezerwa: " + reserves.join(" • ") : "");
  });
  return "## 🏆 NEXO COMMUNITY CUP #01\n" + lines.join("\n\n") +
    "\n\n**Drużyny: " + teams.length + "/" + MAX_TEAMS + "**\n" +
    "Zatwierdzeni gracze indywidualni oczekujący na skład: " + individualCount +
    "\n*Publiczna lista nie zawiera identyfikatorów Steam ani profili FACEIT.*";
}

module.exports = {
  CUP_KEY, MAX_TEAMS, CupError, steamId, parseIndividual,
  parseTeam, registrationIds, canReview, checkTransition, plain, publicList
};
