// Beamer Adventure – named levels (save / load / delete) and the level sequence.
// Saved levels live in data/levels/ (server). They are played in alphabetical order ("01 …", "02 …"):
// reaching the goal flag starts the next level in the bed; after the LAST level comes the mega celebration, then level 1 again.
// app.js keeps everything private in one closure and exposes what is needed as window.BeamerApp.
"use strict";
const A = window.BeamerApp;
const $ = id => document.getElementById(id);

let toastT;
function toast(t) {   // short confirmation, always visible in edit mode
  let el = $("toast");
  if (!el) { el = document.createElement("div"); el.id = "toast"; document.body.appendChild(el); }
  el.textContent = t; el.classList.add("show");
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("show"), 4000);
}
const say = t => { $("lvlstatus").textContent = t; toast(t.length > 110 ? t.slice(0, 110) + "…" : t); };

let playlist = [];   // names, alphabetical (numbers sort numerically)
async function refreshLevels() {
  const list = await (await fetch("api/levels")).json();
  playlist = list.map(l => l.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
  const sel = $("lvlsel"), keep = sel.value; sel.innerHTML = "";
  for (const n of playlist) { const l = list.find(x => x.name === n), o = document.createElement("option"); o.value = n; o.textContent = `${n} (${l.shapes}/${l.items})`; sel.appendChild(o); }
  if (playlist.includes(keep)) sel.value = keep;
}

// puts a saved level into the game; asUser: from the Load button (undo + saved as working level); otherwise from the sequence (not saved)
async function loadLevel(name, asUser) {
  const d = await (await fetch("api/levels/load?name=" + encodeURIComponent(name))).json();
  if (d.error) throw new Error(d.error);
  const L = A.level;
  if (asUser) A.pushUndo();
  L.shapes = d.shapes || []; L.items = d.items || []; L.spawn = d.spawn || L.spawn; L.name = name;
  document.getElementById("bgvideo").pause();
  A.loadBg(d.bg); A.rebuild(); A.applyScale(d.scale || 1, false);
  if (asUser) A.save();
}

window.Levels = {
  info() {   // position of the current level in the playlist, or null (no playlist / level not saved)
    const i = playlist.indexOf(A.level.name);
    return i >= 0 && playlist.length >= 2 ? { idx: i, n: playlist.length, name: A.level.name } : null;
  },
  isLast() { const f = this.info(); return !!f && f.idx === f.n - 1; },
  async advance() {   // after the goal: next level (after the last one: level 1). false = nothing to load, restart this level
    await refreshLevels();
    const i = playlist.indexOf(A.level.name);
    if (i < 0 || playlist.length < 2) return false;
    await loadLevel(playlist[(i + 1) % playlist.length], false);
    return true;
  },
};

async function saveLevel() {
  const name = $("lvlname").value.trim() || $("lvlsel").value;
  if (!name) return say("Type a name first.");
  A.level.name = name;
  const r = await (await fetch("api/levels/save", { method: "POST", body: JSON.stringify({ name, level: A.level }) })).json();
  if (r.error) return say("✖ " + r.error);
  A.save(); await refreshLevels(); $("lvlsel").value = name; shownName = null;   // (the field keeps showing the name)
  say(`💾 Saved "${name}".`);
}
$("btn-lvl-save").onclick = async e => { e.currentTarget.blur(); try { await saveLevel(); } catch (err) { say("✖ Save failed: " + err.message); } };
$("btn-lvl-load").onclick = async e => {
  e.currentTarget.blur();
  const name = $("lvlsel").value; if (!name) return say("Save a level first, then pick it here.");
  try { await loadLevel(name, true); say(`📂 Loaded "${name}" (Cmd+Z = back).`); } catch (err) { say("✖ Load failed: " + err.message); }
};
$("btn-lvl-del").onclick = async e => {
  e.currentTarget.blur();
  const name = $("lvlsel").value; if (!name || !confirm(`Delete saved level "${name}"?`)) return;
  await fetch("api/levels?name=" + encodeURIComponent(name), { method: "DELETE" });
  await refreshLevels();
};
// the name field always shows the current level: after editing just click Save (type another name for "save as")
let shownName = null;
setInterval(() => {
  const inp = $("lvlname"), n = A.level.name || "";
  if (n !== shownName && document.activeElement !== inp) { inp.value = n; shownName = n; if (n && playlist.includes(n)) $("lvlsel").value = n; }
}, 300);
(async () => {   // only with the Python server (not in the static GitHub demo)
  try { const r = await fetch("api/levels"); if (!r.ok) return; $("lvlsec").hidden = false; await refreshLevels(); } catch (e) { /* no server */ }
})();
