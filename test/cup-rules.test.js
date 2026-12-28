const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  steamId, parseIndividual, parseTeam, registrationIds, checkTransition, canReview, publicList
} = require("../cup/rules");

const id = n => String(76561197960265728n + BigInt(n));
const roster = n => Array.from({ length:n }, (_, i) => id(i + 1) + " | gracz" + (i + 1)).join("\n");

test("normalizacja SteamID64 i numerycznych linków", () => {
  assert.equal(steamId(id(1)), id(1));
  assert.equal(steamId("https://steamcommunity.com/profiles/" + id(1) + "/"), id(1));
  assert.equal(steamId("steamcommunity.com/profiles/" + id(1)), id(1));
  assert.equal(steamId("76561202255233023"), "76561202255233023");
  assert.throws(() => steamId("https://example.com/profiles/" + id(1)));
  assert.throws(() => steamId("https://steamcommunity.com/id/random"));
  assert.throws(() => steamId("0"));
});

test("drużyna posiada pięciu podstawowych i maksymalnie dwóch rezerwowych", () => {
  for (const n of [5, 6, 7]) {
    const data = parseTeam({ name:"NEXO Team", roster:roster(n) });
    assert.equal(data.players.filter(p => !p.reserve).length, 5);
    assert.equal(data.players.filter(p => p.reserve).length, n - 5);
    assert.equal(registrationIds("team", data).length, n);
  }
  for (const n of [4, 8]) assert.throws(() => parseTeam({ name:"NEXO Team", roster:roster(n) }));
});

test("powtórzony gracz w składzie jest odrzucany", () => {
  const duplicate = roster(4) + "\n" + id(1) + " | duplikat";
  assert.throws(() => parseTeam({ name:"Test", roster:duplicate }), /inny SteamID64/);
});

test("formularz indywidualny nie wymaga FACEIT, ale wymaga poprawnego TAK/NIE", () => {
  const data = parseIndividual({ nickname:"Gracz", steam:id(20), faceit:"", role:"", recruit:"nie" });
  assert.equal(data.recruit, false);
  assert.deepEqual(registrationIds("individual", data), [id(20)]);
  assert.throws(() => parseIndividual({ nickname:"Gracz", steam:id(20), recruit:"może" }));
});

test("moderator ani właściciel nie rozpatrują własnego zgłoszenia", () => {
  const base = { ownerId:"owner", staffRoleId:"staff", roleIds:["staff"] };
  assert.equal(canReview({ ...base, userId:"mod", applicantId:"mod" }), false);
  assert.equal(canReview({ ...base, userId:"owner", applicantId:"owner" }), false);
  assert.equal(canReview({ ...base, userId:"mod", applicantId:"other" }), true);
  assert.equal(canReview({ ...base, userId:"other", applicantId:"mod", roleIds:[] }), false);
});

test("zaakceptowane zgłoszenie może wycofać tylko niezależna obsługa", () => {
  assert.equal(checkTransition("pending","accept",true,false), false);
  assert.equal(checkTransition("pending","accept",false,true), true);
  assert.equal(checkTransition("accepted","accept",false,true), false);
  assert.equal(checkTransition("pending","withdraw",true,false), true);
  assert.equal(checkTransition("accepted","withdraw",true,false), false);
  assert.equal(checkTransition("accepted","withdraw",false,true), true);
  assert.equal(checkTransition("rejected","accept",false,true), false);
});

test("publiczna lista nie zawiera identyfikatorów Steam ani profilu FACEIT", () => {
  const team = {data: parseTeam({ name:"@everyone NEXO *Test*", roster:roster(7) })};
  const description = publicList([team], 3);
  assert.match(description, /1\/4/);
  assert.match(description, /Wolne miejsce/);
  assert.match(description, /Rezerwa:/);
  assert.match(description, /gracz7/);
  assert.doesNotMatch(description, /7656119/);
  assert.doesNotMatch(description, /@everyone/);
  assert.match(description, /oczekujący na skład: 3/);
});
