// Squall: the admin console. Cheats and match controls typed as commands during a match. By The_headphones
(function (SQ) {
  const $ = (id) => document.getElementById(id);
  const RARITIES = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4, c: 0, u: 1, r: 2, e: 3, l: 4 };
  const PLACES = () => Object.fromEntries(SQ.POIS.map((p) => [p.id, p]));

  // Toggles and multipliers the rest of the game reads. All of them reset when a match starts.
  const flags = {
    god: false,
    infiniteAmmo: false,
    freeBuild: false,
    fly: false,
    freeze: false,
    stormPaused: false,
    stormOff: false,
    speed: 1,
    safeFall: false,
  };

  const log = [];
  const history = [];
  let historyIndex = -1;
  let used = false;

  function player() {
    return SQ.Player.state.ch;
  }

  function aliveBots() {
    return SQ.Game.bots.filter((b) => b.alive);
  }

  // ---- output ----
  function print(text, kind = "") {
    log.push({ text, kind });
    while (log.length > 80) log.shift();
    renderLog();
  }

  function renderLog() {
    const list = $("console-log");
    if (!list) return;
    list.innerHTML = "";
    log.forEach(({ text, kind }) => {
      const li = document.createElement("li");
      if (kind) li.className = `is-${kind}`;
      li.textContent = text;
      list.appendChild(li);
    });
    list.scrollTop = list.scrollHeight;
  }

  function renderStatus() {
    const el = $("admin-status");
    if (!el) return;
    const on = [];
    if (flags.god) on.push("god");
    if (flags.fly) on.push("fly");
    if (flags.infiniteAmmo) on.push("infinite ammo");
    if (flags.freeBuild) on.push("free build");
    if (flags.speed !== 1) on.push(`speed ${flags.speed}×`);
    if (flags.freeze) on.push("bots frozen");
    if (flags.stormPaused) on.push("storm paused");
    if (flags.stormOff) on.push("storm harmless");
    if (SQ.Game.timeScale !== 1) on.push(`time ${SQ.Game.timeScale}×`);
    el.hidden = on.length === 0;
    el.textContent = `Admin · ${on.join(" · ")}`;
  }

  // ---- helpers ----
  function parseRarity(word, fallback) {
    if (word === undefined) return fallback;
    const w = word.toLowerCase();
    if (w in RARITIES) return RARITIES[w];
    const n = Number(w);
    if (Number.isInteger(n) && n >= 0 && n <= 4) return n;
    return null;
  }

  function parseToggle(word, current) {
    if (word === undefined) return !current;
    const w = word.toLowerCase();
    if (["on", "1", "true", "yes"].includes(w)) return true;
    if (["off", "0", "false", "no"].includes(w)) return false;
    return null;
  }

  function addItem(item) {
    const ch = player();
    const res = ch.inventory.add(item);
    if (res.dropped) SQ.Loot.spawn(res.dropped, ch.pos.x, ch.pos.y, ch.pos.z, true);
    if (res.slot !== undefined && item.kind === "weapon") SQ.Player.selectSlot(res.slot);
    ch.refreshHeld();
    return res;
  }

  function fillMagazines() {
    player().inventory.slots.forEach((item) => {
      if (item && item.kind === "weapon") item.mag = SQ.Weapons.stats(item).mag;
    });
  }

  function placeOnGround(x, z) {
    const ch = player();
    const limit = SQ.CFG.BOUNDARY - 2;
    const r = Math.hypot(x, z);
    if (r > limit) {
      x *= limit / r;
      z *= limit / r;
    }
    const y = flags.fly ? Math.max(ch.pos.y, SQ.Terrain.height(x, z) + 2) : SQ.Physics.groundHeight(x, z, 400, ch.radius) + 0.05;
    ch.pos.set(x, y, z);
    ch.vel.set(0, 0, 0);
    if (ch.state !== "ground") {
      ch.state = "ground";
      SQ.Audio.setWind(0);
    }
    ch.onGround = !flags.fly;
    return { x, z };
  }

  // ---- commands ----
  // Each run() returns a line to print, or throws an Error whose message is shown as a mistake.
  const COMMANDS = {
    help: {
      usage: "help [command]",
      about: "List commands, or explain one.",
      quiet: true,
      args: () => Object.keys(COMMANDS),
      run([name]) {
        if (name) {
          const c = COMMANDS[name.toLowerCase().replace(/^\//, "")];
          if (!c) throw new Error(`No command called "${name}".`);
          return `${c.usage}: ${c.about}`;
        }
        Object.values(COMMANDS).forEach((c) => print(`${c.usage.padEnd(30)} ${c.about}`, "info"));
        return "Cheats switch off when a new match starts. Matches with admin commands don't count toward your record.";
      },
    },
    god: {
      usage: "god [on|off]",
      about: "Take no damage from shots, falls, explosions or the storm.",
      args: () => ["on", "off"],
      run([w]) {
        const v = parseToggle(w, flags.god);
        if (v === null) throw new Error("Use god, god on or god off.");
        flags.god = v;
        return `God mode ${v ? "on" : "off"}.`;
      },
    },
    heal: {
      usage: "heal",
      about: "Fill health and shield.",
      run() {
        const ch = player();
        ch.health = SQ.CFG.PLAYER.maxHealth;
        ch.shield = SQ.CFG.PLAYER.maxShield;
        return "Health and shield full.";
      },
    },
    give: {
      usage: "give <item> [rarity|amount]",
      about: "Weapons: ar, shotgun, smg, pistol, sniper (rarity common to legendary). Healing: patch, medkit, cell, flask. Also ammo and mats.",
      args: () => [...Object.keys(SQ.WEAPONS), ...Object.keys(SQ.CONSUMABLES), "ammo", "mats"],
      run([what, extra]) {
        if (!what) throw new Error("Give what? Try give ar legendary, give flask 3, give ammo or give mats 500.");
        const key = what.toLowerCase();
        const ch = player();
        if (SQ.WEAPONS[key]) {
          const rarity = parseRarity(extra, 4);
          if (rarity === null) throw new Error(`Unknown rarity "${extra}". Use common, uncommon, rare, epic or legendary.`);
          const def = SQ.WEAPONS[key];
          const item = SQ.Items.weapon(key, rarity);
          const res = addItem(item);
          ch.inventory.ammo[def.ammo] = Math.min(999, ch.inventory.ammo[def.ammo] + def.pickupAmmo * 3);
          const swapped = res.dropped ? ` Your ${SQ.Items.name(res.dropped)} was dropped to make room.` : "";
          return `Gave ${SQ.RARITY[item.rarity].name} ${def.name} with ammo.${swapped}`;
        }
        if (SQ.CONSUMABLES[key]) {
          const def = SQ.CONSUMABLES[key];
          const count = extra === undefined ? def.stack : Math.floor(Number(extra));
          if (!(count >= 1)) throw new Error("The amount must be a number of 1 or more.");
          const res = addItem(SQ.Items.consumable(key, Math.min(count, def.stack * 5)));
          const swapped = res.dropped ? ` Your ${SQ.Items.name(res.dropped)} was dropped to make room.` : "";
          return `Gave ${def.name} ×${Math.min(count, def.stack * 5)}.${swapped}`;
        }
        if (key === "ammo") {
          const n = extra === undefined ? 999 : Math.floor(Number(extra));
          if (!(n >= 1)) throw new Error("The amount must be a number of 1 or more.");
          Object.keys(ch.inventory.ammo).forEach((k) => {
            ch.inventory.ammo[k] = Math.min(999, ch.inventory.ammo[k] + n);
          });
          return "Ammo topped up for every weapon type.";
        }
        if (key === "mats" || key === "timber" || key === "materials") {
          const n = extra === undefined ? SQ.CFG.BUILD.maxMats : Math.floor(Number(extra));
          if (!Number.isFinite(n)) throw new Error("The amount must be a number.");
          ch.inventory.mats = Math.max(0, Math.min(999, ch.inventory.mats + n));
          return `Timber is now ${ch.inventory.mats}.`;
        }
        throw new Error(`Unknown item "${what}". Type help give for the list.`);
      },
    },
    loadout: {
      usage: "loadout",
      about: "Legendary rifle, shotgun and sniper, healing, full ammo and timber.",
      run() {
        const ch = player();
        const inv = ch.inventory;
        inv.slots.forEach((item, i) => {
          if (item) SQ.Loot.spawn(inv.removeSlot(i), ch.pos.x, ch.pos.y, ch.pos.z, true);
        });
        inv.slots = [
          SQ.Items.weapon("ar", 4),
          SQ.Items.weapon("shotgun", 4),
          SQ.Items.weapon("sniper", 4),
          SQ.Items.consumable("flask", 3),
          SQ.Items.consumable("medkit", 3),
        ];
        Object.keys(inv.ammo).forEach((k) => {
          inv.ammo[k] = 999;
        });
        inv.mats = Math.max(inv.mats, SQ.CFG.BUILD.maxMats);
        SQ.Player.selectSlot(0);
        ch.refreshHeld();
        return "Loadout ready. Anything you were carrying is on the ground at your feet.";
      },
    },
    infammo: {
      usage: "infammo [on|off]",
      about: "Magazines never run dry, so you never reload.",
      args: () => ["on", "off"],
      run([w]) {
        const v = parseToggle(w, flags.infiniteAmmo);
        if (v === null) throw new Error("Use infammo, infammo on or infammo off.");
        flags.infiniteAmmo = v;
        if (v) fillMagazines();
        return `Infinite ammo ${v ? "on" : "off"}.`;
      },
    },
    freebuild: {
      usage: "freebuild [on|off]",
      about: "Build without spending timber.",
      args: () => ["on", "off"],
      run([w]) {
        const v = parseToggle(w, flags.freeBuild);
        if (v === null) throw new Error("Use freebuild, freebuild on or freebuild off.");
        flags.freeBuild = v;
        return `Free building ${v ? "on" : "off"}.`;
      },
    },
    speed: {
      usage: "speed <0.5–4>",
      about: "Movement speed multiplier. speed 1 is normal.",
      args: () => ["1", "1.5", "2", "3"],
      run([w]) {
        const v = Number(w);
        if (w === undefined || !Number.isFinite(v) || v < 0.5 || v > 4) throw new Error("Give a speed from 0.5 to 4, for example speed 2.");
        flags.speed = Math.round(v * 100) / 100;
        return `Movement speed ${flags.speed}×.`;
      },
    },
    fly: {
      usage: "fly [on|off]",
      about: "Fly through anything. WASD moves, Jump rises, Crouch sinks, Sprint is faster.",
      args: () => ["on", "off"],
      run([w]) {
        const v = parseToggle(w, flags.fly);
        if (v === null) throw new Error("Use fly, fly on or fly off.");
        const ch = player();
        if (v && ch.state !== "ground") placeOnGround(ch.pos.x, ch.pos.z);
        flags.fly = v;
        if (v) {
          ch.onGround = false;
          ch.crouching = false;
          ch.vel.set(0, 0, 0);
        } else flags.safeFall = true;
        return v ? "Flying. Jump rises, Crouch sinks." : "Flight off. Your landing won't hurt.";
      },
    },
    tp: {
      usage: "tp <place|zone|x z>",
      about: `Teleport to millbrook, rustworks, pinewood, highridge, barley or hollowstead, the next safe zone, or coordinates.`,
      args: () => [...SQ.POIS.map((p) => p.id), "zone"],
      run(args) {
        if (!args.length) throw new Error("Teleport where? Try tp millbrook, tp zone or tp 40 -60.");
        const first = args[0].toLowerCase();
        if (args.length >= 2 && Number.isFinite(Number(args[0])) && Number.isFinite(Number(args[1]))) {
          const p = placeOnGround(Number(args[0]), Number(args[1]));
          return `Teleported to ${Math.round(p.x)}, ${Math.round(p.z)}.`;
        }
        if (first === "zone") {
          const n = SQ.Storm.state.next;
          placeOnGround(n.x, n.z);
          return "Teleported to the centre of the next safe zone.";
        }
        const place = PLACES()[first] || SQ.POIS.find((p) => p.name.toLowerCase().startsWith(first));
        if (!place) throw new Error(`Unknown place "${args[0]}". Places: ${SQ.POIS.map((p) => p.id).join(", ")}.`);
        placeOnGround(place.x, place.z);
        return `Teleported to ${place.name}.`;
      },
    },
    kill: {
      usage: "kill <name|nearest|all>",
      about: "Eliminate bots. Their loot drops where they stood.",
      args: () => ["nearest", "all", ...aliveBots().map((b) => b.name.toLowerCase())],
      run([w]) {
        const bots = aliveBots();
        if (!bots.length) throw new Error("There are no bots left standing.");
        if (!w) throw new Error("Kill who? Use a bot's name, nearest or all.");
        const key = w.toLowerCase();
        let targets;
        if (key === "all") targets = bots;
        else if (key === "nearest") {
          const p = player().pos;
          targets = [bots.reduce((best, b) => (Math.hypot(b.pos.x - p.x, b.pos.z - p.z) < Math.hypot(best.pos.x - p.x, best.pos.z - p.z) ? b : best))];
        } else {
          const found = bots.find((b) => b.name.toLowerCase() === key) || bots.find((b) => b.name.toLowerCase().startsWith(key));
          if (!found) throw new Error(`No bot called "${w}" is still standing. Type bots to list them.`);
          targets = [found];
        }
        targets.forEach((b) => SQ.Game.eliminate(b, null, "admin"));
        return targets.length === 1 ? `Eliminated ${targets[0].name}.` : `Eliminated ${targets.length} bots.`;
      },
    },
    freeze: {
      usage: "freeze [on|off]",
      about: "Bots stop moving and shooting.",
      args: () => ["on", "off"],
      run([w]) {
        const v = parseToggle(w, flags.freeze);
        if (v === null) throw new Error("Use freeze, freeze on or freeze off.");
        flags.freeze = v;
        return `Bots ${v ? "frozen" : "moving again"}.`;
      },
    },
    storm: {
      usage: "storm <pause|resume|next|off|on>",
      about: "Pause or resume the circle, skip to its next step, or make it harmless (off) and dangerous again (on).",
      args: () => ["pause", "resume", "next", "off", "on"],
      run([w]) {
        const key = (w || "").toLowerCase();
        const s = SQ.Storm.state;
        if (key === "pause") flags.stormPaused = true;
        else if (key === "resume") flags.stormPaused = false;
        else if (key === "off") flags.stormOff = true;
        else if (key === "on") flags.stormOff = false;
        else if (key === "next") {
          if (s.finished) throw new Error("The storm has already closed completely.");
          const wasWaiting = s.mode === "wait";
          s.timer = 0;
          return wasWaiting ? "The storm starts closing now." : "The storm jumps to its next circle.";
        } else throw new Error("Use storm pause, resume, next, off or on.");
        return {
          pause: "Storm paused.",
          resume: "Storm moving again.",
          off: "The storm can't hurt anyone now.",
          on: "The storm hurts again.",
        }[key];
      },
    },
    time: {
      usage: "time <0.1–3>",
      about: "Speed up or slow down the whole match. time 1 is normal.",
      args: () => ["0.25", "0.5", "1", "2"],
      run([w]) {
        const v = Number(w);
        if (w === undefined || !Number.isFinite(v) || v < 0.1 || v > 3) throw new Error("Give a time scale from 0.1 to 3, for example time 0.5.");
        SQ.Game.timeScale = Math.round(v * 100) / 100;
        return `Time runs at ${SQ.Game.timeScale}×.`;
      },
    },
    bots: {
      usage: "bots",
      about: "List the bots still standing, nearest first.",
      quiet: true,
      run() {
        const p = player().pos;
        const bots = aliveBots()
          .map((b) => ({ b, d: Math.hypot(b.pos.x - p.x, b.pos.z - p.z) }))
          .sort((a, b) => a.d - b.d);
        if (!bots.length) return "No bots left.";
        bots.forEach(({ b, d }) => {
          const held = b.held();
          print(`${b.name.padEnd(10)} ${String(Math.round(d)).padStart(4)} m  ${b.skill.label.padEnd(8)} ${Math.round(b.health)} hp  ${held ? SQ.Items.name(held) : "hatchet"}`, "info");
        });
        return `${bots.length} still standing.`;
      },
    },
    clear: {
      usage: "clear",
      about: "Clear this console.",
      quiet: true,
      run() {
        log.length = 0;
        renderLog();
        return null;
      },
    },
  };

  function run(text) {
    const parts = text.trim().replace(/^\//, "").split(/\s+/).filter(Boolean);
    if (!parts.length) return;
    print(`› ${parts.join(" ")}`, "echo");
    const name = parts[0].toLowerCase();
    const cmd = COMMANDS[name];
    if (!cmd) {
      print(`Unknown command "${parts[0]}". Type help for the list.`, "error");
      return;
    }
    if (!SQ.Game.inMatch() || !player().alive) {
      print("Admin commands work during a match while you're still in it.", "error");
      return;
    }
    try {
      const out = cmd.run(parts.slice(1));
      if (!cmd.quiet) used = true;
      if (out) print(out, "ok");
      if (!cmd.quiet) SQ.Audio.ui();
    } catch (err) {
      print(err.message, "error");
    }
    renderStatus();
  }

  // Tab completion for the command name and its first argument.
  function complete(input) {
    const value = input.value.replace(/^\//, "");
    const parts = value.split(/\s+/);
    let options;
    if (parts.length <= 1) options = Object.keys(COMMANDS);
    else if (parts.length === 2 && COMMANDS[parts[0].toLowerCase()] && COMMANDS[parts[0].toLowerCase()].args) {
      options = COMMANDS[parts[0].toLowerCase()].args();
    } else return;
    const word = parts[parts.length - 1].toLowerCase();
    const matches = options.filter((o) => o.startsWith(word));
    if (!matches.length) return;
    let common = matches[0];
    matches.forEach((m) => {
      while (!m.startsWith(common)) common = common.slice(0, -1);
    });
    parts[parts.length - 1] = matches.length === 1 ? `${matches[0]} ` : common;
    input.value = parts.join(" ");
    if (matches.length > 1) print(matches.join("  "), "info");
  }

  function wire() {
    const form = $("console-form");
    const input = $("console-input");
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = input.value;
      input.value = "";
      if (text.trim()) {
        if (history[history.length - 1] !== text.trim()) history.push(text.trim());
        while (history.length > 50) history.shift();
      }
      historyIndex = -1;
      run(text);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Tab") {
        event.preventDefault();
        complete(input);
      } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        if (!history.length) return;
        event.preventDefault();
        if (historyIndex < 0) historyIndex = history.length;
        historyIndex = Math.max(0, Math.min(history.length, historyIndex + (event.key === "ArrowUp" ? -1 : 1)));
        input.value = history[historyIndex] || "";
        requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length));
      }
    });
  }

  const Admin = {
    flags,
    get usedThisMatch() {
      return used;
    },
    init() {
      wire();
      print("Admin console. Type help for the list of commands.", "info");
    },
    focus() {
      const input = $("console-input");
      input.value = "";
      historyIndex = -1;
      renderLog();
      requestAnimationFrame(() => input.focus());
    },
    blur() {
      $("console-input").blur();
    },
    resetMatch() {
      Object.assign(flags, {
        god: false, infiniteAmmo: false, freeBuild: false, fly: false, freeze: false,
        stormPaused: false, stormOff: false, speed: 1, safeFall: false,
      });
      SQ.Game.timeScale = 1;
      used = false;
      renderStatus();
    },
    run,
    commands: COMMANDS,
  };

  SQ.Admin = Admin;
})(window.SQ = window.SQ || {});
