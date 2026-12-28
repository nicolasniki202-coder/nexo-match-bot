const { SlashCommandBuilder } = require("discord.js");

function cupCommand() {
  return new SlashCommandBuilder()
    .setName("cup")
    .setDescription("NEXO Community Cup – obsługa zapisów.")
    .addSubcommand(s => s.setName("panel").setDescription("Opublikuj lub odśwież panel zapisów i listę drużyn."))
    .addSubcommand(s => s.setName("otworz").setDescription("Otwórz zapisy turniejowe."))
    .addSubcommand(s => s.setName("zamknij").setDescription("Zamknij nowe zapisy, zachowując istniejące tickety."))
    .addSubcommand(s => s.setName("lista").setDescription("Odśwież publiczną listę zaakceptowanych drużyn."))
    .addSubcommand(s => s.setName("ticket").setDescription("Przywróć panel decyzji w bieżącym tickecie."))
    .addSubcommand(s => s.setName("usun-ticket").setDescription("Usuń zakończony ticket (zgłoszenie pozostanie w bazie)."))
    .toJSON();
}

module.exports = { cupCommand };
