const { registerCommands } = require("./services/discordService");

if (!process.env.DISCORD_TOKEN || !process.env.DISCORD_CLIENT_ID || !process.env.DISCORD_GUILD_ID) {
  console.error("Brakuje DISCORD_TOKEN, DISCORD_CLIENT_ID lub DISCORD_GUILD_ID.");
  process.exit(1);
}

registerCommands().catch(error => {
  console.error("Nie udało się zarejestrować komend:", error);
  process.exit(1);
});
