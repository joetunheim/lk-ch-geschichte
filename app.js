/* Digitale LK «Schweizer Geschichte – Spuren der Vergangenheit» (5./6. Klasse)
   Kinder: Startcode → Name/Klasse → eine Aufgabe pro Seite → Abgabe als Datei (bleibt auf dem Gerät).
   LP: LP-Code → Dateien einlesen → Punkte, Note, CSV. Kein Server, keine Daten an Dritte. */
(function () {
  "use strict";

  const CFG = window.LK_CONFIG || {};
  const DATA = window.LK_DATA;
  const LS = {
    settings: "lkch-settings",
    attempt: "lkch-attempt-" + (DATA && DATA.version),
    lpFiles: "lkch-lp-abgaben-" + (DATA && DATA.version),
    lpScores: "lkch-lp-bewertung-" + (DATA && DATA.version),
    lpSet: "lkch-lp-einstellungen",
  };

  /* ---------- kleine Helfer ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return el;
  };
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* egal */ } },
  };
  const normCode = (c) => String(c || "").toUpperCase().replace(/\s+/g, "");
  const fmt = (x) => (Math.round(x * 100) / 100).toString().replace(".", ".");
  const pp = (n) => (n === 1 ? "1 P." : n + " P.");

  function show(id) {
    document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("is-active", s.id === id));
    window.scrollTo(0, 0);
  }

  /* ---------- Entschlüsseln (AES-GCM, Schlüssel aus Code via PBKDF2) ---------- */
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function decrypt(blob, code) {
    if (!window.crypto || !crypto.subtle) throw new Error("nocrypto");
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64(blob.salt), iterations: blob.iter, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(blob.iv) }, key, b64(blob.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  }

  /* ---------- Modal und Lightbox ---------- */
  function confirmBox(title, body, yesText = "OK", noText = "Abbrechen") {
    return new Promise((resolve) => {
      $("#modal-title").textContent = title;
      const b = $("#modal-body"); b.innerHTML = ""; b.append(typeof body === "string" ? h("p", {}, body) : body);
      $("#modal-yes").textContent = yesText; $("#modal-no").textContent = noText;
      $("#modal-no").hidden = !noText;
      $("#modal").hidden = false; $("#modal-yes").focus();
      const done = (v) => { $("#modal").hidden = true; $("#modal-yes").onclick = $("#modal-no").onclick = null; resolve(v); };
      $("#modal-yes").onclick = () => done(true);
      $("#modal-no").onclick = () => done(false);
    });
  }
  function zoom(src, alt) { $("#lightbox-img").src = src; $("#lightbox-img").alt = alt || ""; $("#lightbox").hidden = false; $("#lightbox-close").focus(); }
  $("#lightbox").addEventListener("click", () => { $("#lightbox").hidden = true; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#lightbox").hidden = true; });

  /* ---------- Schrift (NTA) ---------- */
  const settings = Object.assign({ fs: 2, lese: false }, store.get(LS.settings, {}));
  function applySettings() {
    document.documentElement.classList.remove("fs-1", "fs-2", "fs-3", "fs-4");
    document.documentElement.classList.add("fs-" + settings.fs);
    document.body.classList.toggle("lese", !!settings.lese);
    $("#font-size").textContent = settings.fs;
    $("#font-lese").setAttribute("aria-pressed", settings.lese ? "true" : "false");
    $("#font-minus").disabled = settings.fs <= 1; $("#font-plus").disabled = settings.fs >= 4;
    store.set(LS.settings, settings);
    if (state.test && $("#s-test").classList.contains("is-active")) renderPage(); // Zeitstrahl-Bild wechseln
  }
  $("#font-minus").onclick = () => { settings.fs = Math.max(1, settings.fs - 1); applySettings(); };
  $("#font-plus").onclick = () => { settings.fs = Math.min(4, settings.fs + 1); applySettings(); };
  $("#font-lese").onclick = () => { settings.lese = !settings.lese; applySettings(); };

  /* ================================================================
     KINDERANSICHT
     ================================================================ */
  const state = { test: null, attempt: null, page: 0 };

  if (!DATA) { document.body.innerHTML = "<p style='padding:2rem'>Daten fehlen (data.js).</p>"; return; }

  $("#f-code").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = normCode($("#code").value);
    $("#code-msg").textContent = code ? "Einen Moment …" : "Bitte den Startcode eintippen.";
    if (!code) return;
    try {
      state.test = await decrypt(DATA.test, code);
      $("#code-msg").textContent = "";
      afterCode();
    } catch (err) {
      $("#code-msg").textContent = err.message === "nocrypto"
        ? "Dieser Browser kann die Prüfung nicht öffnen. Bitte melde dich bei der Lehrperson."
        : "Der Code stimmt nicht. Schau nochmals an die Wandtafel.";
    }
  });

  function afterCode() {
    const saved = store.get(LS.attempt, null);
    if (saved && saved.submitted) { state.attempt = saved; showDone(); return; }
    if (saved && saved.vorname) { state.attempt = saved; startTest(); return; }
    // Klassenauswahl
    const box = $("#klassen"); box.innerHTML = "";
    (CFG.klassen || ["5a", "6a", "5c", "6c"]).forEach((k) => {
      box.append(h("button", { type: "button", class: "pill", role: "radio", "aria-checked": "false", "data-k": k,
        onclick: (ev) => { box.querySelectorAll(".pill").forEach((p) => p.setAttribute("aria-checked", "false")); ev.currentTarget.setAttribute("aria-checked", "true"); } }, k));
    });
    show("s-name"); $("#vorname").focus();
  }

  $("#f-name").addEventListener("submit", (e) => {
    e.preventDefault();
    const vorname = $("#vorname").value.trim(), nachname = $("#nachname").value.trim();
    const sel = $("#klassen .pill[aria-checked='true']");
    if (!vorname || !nachname) { $("#name-msg").textContent = "Bitte Vorname und Nachname eintippen."; return; }
    if (!sel) { $("#name-msg").textContent = "Bitte deine Klasse wählen."; return; }
    const klasse = sel.dataset.k;
    state.attempt = { vorname, nachname, klasse, stufe: klasse.charAt(0), answers: {}, selbst: {}, page: 0,
      started: new Date().toISOString(), submitted: false };
    save();
    startTest();
  });

  function stufe() { return state.test.stufen[state.attempt.stufe]; }
  function pages() {
    const a = stufe().aufgaben.map((x) => ({ kind: "aufgabe", aufgabe: x }));
    a.push({ kind: "selbst" }, { kind: "abgabe" });
    return a;
  }
  function save() {
    const ok = store.set(LS.attempt, state.attempt);
    const s = $("#saved");
    if (s) s.textContent = ok ? "gespeichert ✓" : "";
  }

  function startTest() {
    state.page = Math.min(state.attempt.page || 0, pages().length - 1);
    $("#bar-who").textContent = "· " + state.attempt.vorname + " " + state.attempt.nachname + " · " + state.attempt.klasse;
    show("s-test");
    renderPage();
  }

  $("#prev").onclick = () => go(state.page - 1);
  $("#next").onclick = () => go(state.page + 1);
  function go(i) {
    const n = pages().length;
    if (i < 0 || i >= n) return;
    state.page = i; state.attempt.page = i; save();
    renderPage();
    window.scrollTo(0, 0);
    $("#page").focus({ preventScroll: true });
  }

  /* Wie viele Felder eines Teils sind leer? */
  function openCount(part) {
    const a = state.attempt.answers[part.id];
    switch (part.type) {
      case "match": return part.zeilen.reduce((s, z) => s + part.spalten.filter((c) => !(a && a[z.id] && a[z.id][c.key])).length, 0);
      case "zwei": return part.zeilen.filter((z) => !(a && a[z.id])).length;
      case "eins": return a ? 0 : 1;
      case "aussagen": { let n = 0; for (let i = 1; i <= part.n; i++) { const r = (a && a[i]) || {}; if (!(r.a || "").trim()) n++; if (!(r.b || "").trim()) n++; } return n; }
      case "texte": return part.felder.filter((f) => !((a && a[f.id]) || "").trim()).length;
      case "orte": return part.zeilen.filter((z) => !((a && a[z.id]) || "").trim()).length;
    }
    return 0;
  }
  const aufgabeOpen = (auf) => auf.parts.reduce((s, p) => s + openCount(p), 0);

  function renderNav() {
    const nav = $("#steps-nav"); nav.innerHTML = "";
    pages().forEach((p, i) => {
      const label = p.kind === "aufgabe" ? String(p.aufgabe.nr) : p.kind === "selbst" ? "☺" : "✓";
      const full = p.kind === "aufgabe" ? aufgabeOpen(p.aufgabe) === 0 : p.kind === "selbst" ? !!(state.attempt.selbst.links && state.attempt.selbst.rechts) : false;
      nav.append(h("button", { type: "button", class: "step-dot" + (i === state.page ? " is-current" : "") + (full ? " is-full" : ""),
        "aria-label": p.kind === "aufgabe" ? "Aufgabe " + p.aufgabe.nr : p.kind === "selbst" ? "Zum Schluss" : "Abgeben",
        "aria-current": i === state.page ? "step" : null, onclick: () => go(i) }, label));
    });
    $("#prev").disabled = state.page === 0;
    $("#next").hidden = state.page === pages().length - 1;
  }

  function renderPage() {
    const p = pages()[state.page];
    const root = $("#page"); root.innerHTML = "";
    if (p.kind === "aufgabe") root.append(renderAufgabe(p.aufgabe));
    else if (p.kind === "selbst") root.append(renderSelbst());
    else root.append(renderAbgabe());
    renderNav();
  }

  function bild(name) {
    const b = state.test.bilder;
    if (name === "zeitstrahl") return b["zeitstrahl_" + state.attempt.stufe + (settings.lese ? "_dys" : "")];
    return b[name];
  }
  function figure(src, alt, caption) {
    return h("figure", { class: "figure" },
      h("img", { src, alt, onclick: () => zoom(src, alt) }),
      caption ? h("figcaption", {}, caption) : null,
      h("div", { class: "zoomhint" }, "Klicke auf das Bild, um es gross zu sehen."));
  }

  function renderAufgabe(auf) {
    const wrap = h("div");
    wrap.append(h("div", { class: "task-head" },
      h("h1", {}, h("span", { class: "task-nr" }, auf.nr + "."), auf.titel),
      h("span", { class: "task-pkt" }, pp(auf.pkt))));
    if (auf.intro) wrap.append(h("p", { class: "intro" }, auf.intro));
    if (auf.bild === "zeitstrahl") wrap.append(figure(bild("zeitstrahl"), "Zeitstrahl mit den Balken 1 bis 4"));
    if (auf.bild === "arena") {
      wrap.append(h("div", { class: "quelle" },
        figure(bild("arena"), "Foto: Arena von Windisch", null),
        h("div", { class: "kurz" },
          auf.kurz.map((k) => h("p", {}, k.fett ? h("strong", {}, k.text) : k.text)),
          h("div", { class: "wort" }, h("strong", {}, "Wörter erklärt"), h("br"), auf.wort))));
      wrap.append(h("p", { class: "zoomhint" }, auf.nachweis));
    }
    if (auf.bild === "arena_klein") {
      wrap.append(h("div", { class: "thumb" },
        h("img", { src: bild("arena"), alt: "Foto: Arena von Windisch (Aufgabe 3)", onclick: () => zoom(bild("arena"), "Arena von Windisch") }),
        h("span", { class: "muted" }, "Die Quelle aus Aufgabe 3. Klicke auf das Bild, um es gross zu sehen.")));
    }
    auf.parts.forEach((part) => wrap.append(renderPart(part, auf)));
    return wrap;
  }

  function setAns(id, updater) {
    const cur = state.attempt.answers[id];
    state.attempt.answers[id] = updater(cur);
    save();
  }

  function radioGroup(options, value, onPick, labelOf = (o) => o, valOf = (o) => o, aria) {
    const g = h("div", { class: "pills", role: "radiogroup", "aria-label": aria || null });
    options.forEach((o) => {
      const v = valOf(o);
      g.append(h("button", { type: "button", class: "pill", role: "radio", "aria-checked": String(value === v),
        onclick: (ev) => {
          g.querySelectorAll(".pill").forEach((b) => b.setAttribute("aria-checked", "false"));
          ev.currentTarget.setAttribute("aria-checked", "true");
          onPick(v); renderNav();
        } }, labelOf(o)));
    });
    return g;
  }

  function textArea(value, rows, onInput, label) {
    const t = h("textarea", { rows: String(rows || 2), "aria-label": label || null, spellcheck: "false" });
    t.value = value || "";
    let timer;
    t.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { onInput(t.value); renderNav(); }, 250); });
    t.addEventListener("blur", () => { clearTimeout(timer); onInput(t.value); renderNav(); });
    return t;
  }

  function renderPart(part) {
    const box = h("section", { class: "part" + (part.erweitert ? " erw" : "") });
    if (part.erweitert) box.append(h("div", { class: "erw-tag" }, "Erweiterter Anspruch"));
    box.append(h("p", { class: "prompt" }, part.prompt + " ", h("span", { class: "pp" }, "(" + pp(part.pkt) + ")")));
    const a = state.attempt.answers[part.id];

    if (part.type === "match") {
      if (part.legende) box.append(h("div", { class: "legend" }, h("strong", {}, part.legende.titel), part.legende.zeilen.map((z) => h("div", {}, z))));
      const rows = h("div", { class: "grid-rows" });
      part.zeilen.forEach((z) => {
        const cells = h("div", { class: "row-cells" });
        part.spalten.forEach((c) => {
          const v = a && a[z.id] ? a[z.id][c.key] : null;
          cells.append(h("div", { class: "cell" }, h("span", { class: "cell-label" }, c.label),
            radioGroup(c.optionen, v, (val) => setAns(part.id, (cur) => { cur = cur || {}; cur[z.id] = Object.assign({}, cur[z.id], { [c.key]: val }); return cur; }),
              undefined, undefined, z.text + ": " + c.label)));
        });
        rows.append(h("div", { class: "row" }, h("div", { class: "row-text" }, z.text), cells));
      });
      box.append(rows);
    }

    if (part.type === "zwei") {
      const rows = h("div", { class: "grid-rows" });
      part.zeilen.forEach((z) => {
        rows.append(h("div", { class: "row" },
          h("div", { class: "row-text" }, z.id + ". " + z.text),
          h("div", { class: "row-cells" }, radioGroup(part.optionen, a ? a[z.id] : null,
            (val) => setAns(part.id, (cur) => Object.assign({}, cur, { [z.id]: val })), undefined, undefined, z.text))));
      });
      box.append(rows);
    }

    if (part.type === "eins") {
      const g = h("div", { class: "opts", role: "radiogroup" });
      part.optionen.forEach((o) => {
        g.append(h("button", { type: "button", class: "opt", role: "radio", "aria-checked": String(a === o.id),
          onclick: (ev) => { g.querySelectorAll(".opt").forEach((b) => b.setAttribute("aria-checked", "false")); ev.currentTarget.setAttribute("aria-checked", "true"); setAns(part.id, () => o.id); renderNav(); } }, o.text));
      });
      box.append(g);
    }

    if (part.type === "aussagen") {
      for (let i = 1; i <= part.n; i++) {
        const r = (a && a[i]) || {};
        box.append(h("div", { class: "aussage" },
          h("div", { class: "aussage-nr" }, "Aussage " + i),
          h("label", { class: "field" }, h("span", { class: "field-vor" }, part.kopf[0]),
            textArea(r.a, 2, (v) => setAns(part.id, (cur) => { cur = cur || {}; cur[i] = Object.assign({}, cur[i], { a: v }); return cur; }))),
          h("label", { class: "field" }, h("span", { class: "field-vor" }, part.kopf[1]),
            textArea(r.b, 2, (v) => setAns(part.id, (cur) => { cur = cur || {}; cur[i] = Object.assign({}, cur[i], { b: v }); return cur; })))));
      }
    }

    if (part.type === "texte") {
      part.felder.forEach((f) => {
        box.append(h("label", { class: "field" },
          f.vor ? h("span", { class: "field-vor" }, f.vor + "…") : null,
          textArea(a ? a[f.id] : "", f.zeilen, (v) => setAns(part.id, (cur) => Object.assign({}, cur, { [f.id]: v })), f.vor || part.prompt)));
      });
    }

    if (part.type === "orte") {
      let last = null;
      const inputs = {};
      box.append(h("div", { class: "woerter" }, h("span", { class: "muted" }, "Wörter:"),
        part.woerter.map((w) => h("button", { type: "button", class: "wort-chip", title: "Ins Feld einsetzen",
          onclick: () => { const inp = last || Object.values(inputs).find((i) => !i.value.trim()) || Object.values(inputs)[0]; inp.value = w; inp.dispatchEvent(new Event("change")); inp.focus(); } }, w))));
      part.zeilen.forEach((z) => {
        const inp = h("input", { type: "text", class: "input", "aria-label": "Ort " + z.id, spellcheck: "false", placeholder: "Ort" });
        inp.value = (a && a[z.id]) || "";
        const upd = () => { setAns(part.id, (cur) => Object.assign({}, cur, { [z.id]: inp.value })); renderNav(); };
        inp.addEventListener("input", upd); inp.addEventListener("change", upd);
        inp.addEventListener("focus", () => { last = inp; });
        inputs[z.id] = inp;
        box.append(h("div", { class: "ort-row" }, h("strong", {}, z.id), h("span", {}, z.text), inp));
      });
    }
    return box;
  }

  function renderSelbst() {
    const s = state.test.selbst, a = state.attempt.selbst;
    const col = (key) => {
      const q = s[key];
      const g = h("div", { class: "opts", role: "radiogroup", "aria-label": q.frage });
      q.optionen.forEach((o, i) => {
        const v = String.fromCharCode(97 + i);
        g.append(h("button", { type: "button", class: "opt", role: "radio", "aria-checked": String(a[key] === v),
          onclick: (ev) => { g.querySelectorAll(".opt").forEach((b) => b.setAttribute("aria-checked", "false")); ev.currentTarget.setAttribute("aria-checked", "true"); a[key] = v; save(); renderNav(); } },
          v + ") " + o));
      });
      return h("div", { class: "part" }, h("p", { class: "prompt" }, q.frage), g);
    };
    return h("div", {},
      h("div", { class: "task-head" }, h("h1", {}, "Zum Schluss")),
      h("p", { class: "intro" }, "Das gibt keine Punkte. Kreuze ehrlich an."),
      h("div", { class: "selbst" }, col("links"), col("rechts")));
  }

  function renderAbgabe() {
    const list = h("ul", { class: "check-list" });
    let total = 0;
    pages().forEach((p, i) => {
      if (p.kind !== "aufgabe") return;
      const n = aufgabeOpen(p.aufgabe); total += n;
      list.append(h("li", {},
        h("span", {}, h("strong", {}, p.aufgabe.nr + ". "), p.aufgabe.titel),
        h("span", {}, n === 0 ? h("span", { class: "st-ok" }, "fertig ✓") : h("span", { class: "st-open" }, n === 1 ? "1 Feld leer" : n + " Felder leer"),
          " ", n ? h("button", { type: "button", class: "btn btn-small", onclick: () => go(i) }, "anschauen") : null)));
    });
    return h("div", {},
      h("div", { class: "task-head" }, h("h1", {}, "Abgeben")),
      h("p", { class: "intro" }, total === 0 ? "Du hast alle Felder ausgefüllt. Lies deine Antworten nochmals durch, bevor du abgibst."
        : "Noch nicht alles ist ausgefüllt. Du kannst zurückgehen oder trotzdem abgeben."),
      list,
      h("p", {}, h("button", { type: "button", class: "btn btn-primary btn-block", onclick: submit }, "Prüfung abgeben")));
  }

  function fileName(a) {
    const clean = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
    return "LK-CH-Geschichte_" + a.klasse + "_" + clean(a.nachname) + "_" + clean(a.vorname) + ".txt";
  }
  function download(a) {
    const payload = { format: "lkch-abgabe-1", version: DATA.version, vorname: a.vorname, nachname: a.nachname, klasse: a.klasse, stufe: a.stufe,
      started: a.started, submittedAt: a.submittedAt, schrift: { stufe: settings.fs, leseschrift: !!settings.lese },
      answers: a.answers, selbst: a.selbst };
    const blob = new Blob([JSON.stringify(payload, null, 1)], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = h("a", { href: url, download: fileName(a) });
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function submit() {
    const ok = await confirmBox("Prüfung abgeben?", "Danach kannst du nichts mehr ändern.", "Ja, abgeben", "Noch nicht");
    if (!ok) return;
    state.attempt.submitted = true; state.attempt.submittedAt = new Date().toISOString();
    save();
    download(state.attempt);
    showDone();
  }
  function showDone() {
    $("#done-lead").textContent = "Danke, " + state.attempt.vorname + ". Deine Antworten sind gespeichert.";
    $("#done-file").textContent = fileName(state.attempt);
    $("#done-task").textContent = "«" + (CFG.learningViewAufgabe || "Lernkontrolle") + "»";
    show("s-done");
  }
  $("#redownload").onclick = () => download(state.attempt);

  async function askLpCode(title) {
    const inp = h("input", { type: "password", class: "input", "aria-label": "LP-Code" });
    const body = h("div", {}, h("p", {}, "Nur für Lehrpersonen. LP-Code eingeben:"), inp);
    setTimeout(() => inp.focus(), 50);
    if (!(await confirmBox(title, body, "Weiter", "Abbrechen"))) return null;
    try { return await decrypt(DATA.key, inp.value.trim().toUpperCase().replace(/\s+/g, "")); }
    catch (e) { await confirmBox("Code falsch", "Der LP-Code stimmt nicht.", "OK", ""); return null; }
  }
  $("#reset-attempt").onclick = async () => {
    const key = await askLpCode("Gerät zurücksetzen");
    if (!key) return;
    if (!(await confirmBox("Wirklich zurücksetzen?", "Die gespeicherte Prüfung auf diesem Gerät wird gelöscht. Die heruntergeladene Datei bleibt im Ordner Downloads.", "Zurücksetzen", "Abbrechen"))) return;
    store.del(LS.attempt); location.reload();
  };

  /* ================================================================
     LP-ANSICHT
     ================================================================ */
  const lp = { key: null, test: null, files: [], scores: {}, view: { mode: "home" } };

  $("#to-lp").onclick = () => { show("s-lp-login"); $("#lpcode").focus(); };
  $("#lp-back").onclick = () => show("s-code");
  $("#f-lp").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#lp-msg").textContent = "Einen Moment …";
    try {
      lp.key = await decrypt(DATA.key, $("#lpcode").value.trim().toUpperCase().replace(/\s+/g, ""));
      lp.test = await decrypt(DATA.test, lp.key.start);
      $("#lp-msg").textContent = ""; $("#lpcode").value = "";
      lp.files = store.get(LS.lpFiles, []);
      lp.scores = store.get(LS.lpScores, {});
      lp.set = Object.assign({ untergrenze: lp.key.note.untergrenze, runden: lp.key.note.runden }, store.get(LS.lpSet, {}));
      show("s-lp"); lpRender();
    } catch (err) { $("#lp-msg").textContent = "Der LP-Code stimmt nicht."; }
  });
  $("#lp-home").onclick = () => { lp.view = { mode: "home" }; lpRender(); };

  const fid = (f) => [f.klasse, f.nachname, f.vorname, f.submittedAt || f.started].join("|");
  const lpSave = () => { store.set(LS.lpFiles, lp.files); store.set(LS.lpScores, lp.scores); store.set(LS.lpSet, lp.set); };

  async function readFiles(fileList) {
    let added = 0, replaced = 0, bad = [];
    for (const file of fileList) {
      try {
        const obj = JSON.parse(await file.text());
        if (obj.format !== "lkch-abgabe-1" || !obj.answers) throw new Error("format");
        const i = lp.files.findIndex((f) => fid(f) === fid(obj));
        if (i >= 0) { lp.files[i] = obj; replaced++; } else { lp.files.push(obj); added++; }
      } catch (e) { bad.push(file.name); }
    }
    lpSave(); lpRender();
    const msg = added + " neu, " + replaced + " ersetzt" + (bad.length ? ". Nicht lesbar: " + bad.join(", ") : ".");
    confirmBox("Dateien eingelesen", msg, "OK", "");
  }

  /* --- Bewertung --- */
  const normWord = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "");
  function lev(a, b) {
    const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }
  /* Ort erkannt, wenn der Abstand zum Zielwort klein und kleiner als zu den anderen Wörtern ist */
  function ortMatch(text, ziel, woerter) {
    const t = normWord(text); if (!t) return { ok: false, leer: true };
    const dist = woerter.map((w) => ({ w, d: lev(t, normWord(w)) })).sort((x, y) => x.d - y.d);
    const best = dist[0];
    const tol = Math.max(1, Math.floor(normWord(ziel).length / 4));
    const ok = best.w === ziel && best.d <= tol && (dist.length < 2 || dist[1].d > best.d);
    return { ok, pruefen: !ok && !(best.d <= tol && best.w !== ziel) };
  }

  /* Punkte eines Teils: {pts, max, pending, pruefen, detail} */
  function scorePart(file, partId) {
    const k = lp.key.stufen[file.stufe].teile[partId];
    const a = file.answers[partId];
    const sc = (lp.scores[fid(file)] || {})[partId] || {};
    if (k.art === "auto") {
      let pts = 0, pruefen = false; const detail = {};
      if (k.regel === "match") for (const [row, cols] of Object.entries(k.loesung)) for (const [c, v] of Object.entries(cols)) {
        const ok = !!(a && a[row] && a[row][c] === v); detail[row + "." + c] = ok; if (ok) pts += k.proZelle;
      }
      if (k.regel === "zwei") for (const [row, v] of Object.entries(k.loesung)) { const ok = !!(a && a[row] === v); detail[row] = ok; if (ok) pts += 1; }
      if (k.regel === "eins") { const ok = a === k.loesung; detail.x = ok; if (ok) pts = 1; }
      if (k.regel === "orte") for (const [row, ziel] of Object.entries(k.loesung)) {
        const r = ortMatch(a && a[row], ziel, k.woerter); detail[row] = r.ok; if (r.ok) pts += 1; if (r.pruefen) pruefen = true;
      }
      const overridden = typeof sc.ovr === "number";
      return { pts: overridden ? sc.ovr : pts, auto: pts, max: k.max, pending: false, pruefen: pruefen && !overridden, overridden, detail };
    }
    let pts = 0, pending = false;
    for (const c of k.kriterien) { const v = sc[c.id]; if (typeof v === "number") pts += v; else pending = true; }
    return { pts, max: k.max, pending, manual: true };
  }
  function scoreFile(file) {
    const st = lp.test.stufen[file.stufe];
    let total = 0, pending = false, pruefen = false;
    const perA = st.aufgaben.map((auf) => {
      let p = 0, m = 0, pe = false, pr = false;
      auf.parts.forEach((part) => { const s = scorePart(file, part.id); p += s.pts; m += s.max; pe = pe || s.pending; pr = pr || s.pruefen; });
      total += p; pending = pending || pe; pruefen = pruefen || pr;
      return { nr: auf.nr, pts: p, max: m, pending: pe, pruefen: pr };
    });
    return { perA, total, max: st.max, pending, pruefen, note: note(total, st.max) };
  }
  function note(p, max) {
    const r = lp.set.runden || 0.25;
    let n = 1 + 5 * Math.min(p, max) / max;
    n = Math.floor(n / r + 0.5 + 1e-9) * r;
    return Math.min(6, Math.max(lp.set.untergrenze || 1, n));
  }
  const nf = (n) => n.toFixed(2);

  /* --- Ansichten --- */
  function lpRender() {
    const root = $("#lp"); root.innerHTML = "";
    if (lp.view.mode === "kind") return lpKind(root);
    if (lp.view.mode === "teil") return lpTeil(root);
    lpHome(root);
  }

  function lpHome(root) {
    const inp = h("input", { type: "file", multiple: true, accept: ".txt,.json", hidden: true, onchange: (e) => readFiles(e.target.files) });
    const drop = h("div", { class: "drop" },
      h("p", {}, h("strong", {}, "Abgabe-Dateien hierher ziehen"), " (LK-CH-Geschichte_….txt) oder ",
        h("button", { type: "button", class: "btn btn-small", onclick: () => inp.click() }, "Dateien wählen")), inp,
      h("p", { class: "muted" }, "Die Dateien bleiben in diesem Browser auf diesem Computer. Nichts wird hochgeladen."));
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("is-over"); readFiles(e.dataTransfer.files); });
    root.append(drop);

    const sel = h("select", { onchange: (e) => { lp.set.untergrenze = parseFloat(e.target.value); lpSave(); lpRender(); } },
      [1, 2, 3].map((v) => h("option", { value: String(v), selected: lp.set.untergrenze === v ? "selected" : null }, v === 1 ? "keine (1.0)" : v.toFixed(1))));
    root.append(h("div", { class: "lp-settings" },
      h("span", {}, "Note = 1 + 5 · Punkte / Max, auf 0.25 gerundet. Untergrenze: "), sel,
      lp.files.length ? h("button", { type: "button", class: "btn btn-small", onclick: async () => {
        if (await confirmBox("Alle Abgaben entfernen?", "Abgaben und Bewertungen werden aus diesem Browser gelöscht. Vorher «Sicherung» machen.", "Entfernen", "Abbrechen")) {
          lp.files = []; lp.scores = {}; lpSave(); lpRender();
        } } }, "Alle entfernen") : null));

    ["5", "6"].forEach((stu) => {
      const files = lp.files.filter((f) => f.stufe === stu).sort((a, b) => (a.klasse + a.nachname + a.vorname).localeCompare(b.klasse + b.nachname + b.vorname, "de"));
      const st = lp.test.stufen[stu];
      root.append(h("h2", {}, stu + ". Klasse · " + files.length + (files.length === 1 ? " Abgabe" : " Abgaben") + " · max. " + st.max + " P."));
      // offene Teile direkt bewerten
      const manualParts = st.aufgaben.flatMap((auf) => auf.parts.filter((p) => lp.key.stufen[stu].teile[p.id].art === "manuell").map((p) => ({ auf, p })));
      if (files.length) root.append(h("div", { class: "kid-nav" }, h("span", { class: "muted" }, "Offene Aufgaben für alle bewerten:"),
        manualParts.map(({ auf, p }) => {
          const open = files.filter((f) => scorePart(f, p.id).pending).length;
          return h("button", { type: "button", class: "btn btn-small", onclick: () => { lp.view = { mode: "teil", stufe: stu, part: p.id }; lpRender(); } },
            "A" + auf.nr + (p.id.match(/[ab]$/) ? p.id.slice(-1) : ""), open ? h("span", { class: "badge badge-pend" }, open + " offen") : h("span", { class: "badge badge-ok" }, "✓"));
        })));
      if (!files.length) { root.append(h("p", { class: "muted" }, "Noch keine Abgaben.")); return; }
      const head = h("tr", {}, h("th", { class: "l" }, "Klasse"), h("th", { class: "l" }, "Name"),
        st.aufgaben.map((auf) => h("th", { class: auf.parts.some((p) => p.erweitert) ? "erw-col" : null, title: auf.titel }, "A" + auf.nr + " /" + auf.pkt)),
        h("th", {}, "Total /" + st.max), h("th", {}, "Note"), h("th", {}, ""));
      const body = h("tbody");
      const sums = st.aufgaben.map(() => 0), cnt = st.aufgaben.map(() => 0);
      files.forEach((f) => {
        const s = scoreFile(f);
        s.perA.forEach((x, i) => { if (!x.pending) { sums[i] += x.pts; cnt[i]++; } });
        body.append(h("tr", {},
          h("td", { class: "l" }, f.klasse), h("td", { class: "l" }, f.nachname + " " + f.vorname),
          s.perA.map((x) => h("td", { class: x.pending || x.pruefen ? "pend" : null, title: x.pending ? "noch nicht fertig bewertet" : x.pruefen ? "Antwort prüfen" : null },
            fmt(x.pts) + (x.pending ? " …" : x.pruefen ? " ?" : ""))),
          h("td", {}, h("strong", {}, fmt(s.total))),
          h("td", {}, s.pending ? h("span", { class: "pend", title: "vorläufig – offene Aufgaben noch nicht bewertet" }, "(" + nf(s.note) + ")") : h("strong", {}, nf(s.note))),
          h("td", {}, h("button", { type: "button", class: "btn btn-small", onclick: () => { lp.view = { mode: "kind", id: fid(f) }; lpRender(); } }, "Bewerten"))));
      });
      body.append(h("tr", { class: "avg" }, h("td", { class: "l", colspan: "2" }, "Ø in %"),
        sums.map((s, i) => h("td", {}, cnt[i] ? Math.round(100 * s / (cnt[i] * st.aufgaben[i].pkt)) + " %" : "–")), h("td", {}, ""), h("td", {}, ""), h("td", {}, "")));
      root.append(h("table", { class: "res" }, h("thead", {}, head), body));
    });
    root.append(h("p", { class: "muted" }, "… = offene Aufgabe noch nicht bewertet · ? = Antwort prüfen (Ort nicht erkannt) · (Note) = vorläufig · Ø nur über fertig bewertete Kinder · gelbe Spalte = enthält erweiterten Anspruch"));
  }

  function setScore(file, partId, critId, val) {
    const id = fid(file);
    lp.scores[id] = lp.scores[id] || {};
    lp.scores[id][partId] = lp.scores[id][partId] || {};
    if (val === null) delete lp.scores[id][partId][critId]; else lp.scores[id][partId][critId] = val;
    lpSave();
  }

  /* Antwort + Lösung + Bewertung für einen Teil (LP) */
  function lpPart(file, part, auf, compact) {
    const k = lp.key.stufen[file.stufe].teile[part.id];
    const a = file.answers[part.id];
    const s = scorePart(file, part.id);
    const box = h("div", { class: "lp-part" + (part.erweitert ? " erw" : "") });
    box.append(h("h3", {}, (compact ? file.nachname + " " + file.vorname + " · " + file.klasse : "A" + auf.nr + " " + (part.prompt.match(/^[ab]\)/) ? part.prompt.slice(0, 2) + " " : "")
      + (compact ? "" : auf.titel)) + (part.erweitert ? " · erweitert" : ""),
      " — ", h("span", { class: s.pending ? "pend" : null }, fmt(s.pts) + " / " + s.max + (s.pending ? " (offen)" : ""))));
    const mark = (ok) => h("span", { class: ok ? "mark-ok" : "mark-no" }, ok ? " ✓" : " ✗");
    const ans = (txt) => h("div", { class: "lp-ans" }, txt && String(txt).trim() ? txt : h("span", { class: "empty" }, "(leer)"));

    if (part.type === "match") part.zeilen.forEach((z) => {
      box.append(h("div", { class: "lp-ans" }, h("strong", {}, z.text + ": "),
        part.spalten.map((c) => { const v = a && a[z.id] ? a[z.id][c.key] : ""; return h("span", {}, c.label + " " + (v || "–"), mark(s.detail[z.id + "." + c.key]), "   "); }),
        h("span", { class: "lp-sol" }, "  Lösung: " + part.spalten.map((c) => k.loesung[z.id][c.key]).join(" / "))));
    });
    if (part.type === "zwei") part.zeilen.forEach((z) => {
      box.append(h("div", { class: "lp-ans" }, z.id + ". " + z.text + " → ", h("strong", {}, (a && a[z.id]) || "–"), mark(s.detail[z.id]),
        h("span", { class: "lp-sol" }, "  Lösung: " + k.loesung[z.id])));
    });
    if (part.type === "eins") {
      const pick = part.optionen.find((o) => o.id === a);
      const sol = part.optionen.find((o) => o.id === k.loesung);
      box.append(h("div", { class: "lp-ans" }, h("strong", {}, pick ? pick.text : "–"), mark(s.detail.x)), h("div", { class: "lp-sol" }, "Lösung: " + sol.text));
    }
    if (part.type === "orte") part.zeilen.forEach((z) => {
      box.append(h("div", { class: "lp-ans" }, z.id + ") ", h("strong", {}, (a && a[z.id]) || "–"), mark(s.detail[z.id]), h("span", { class: "lp-sol" }, "  Lösung: " + k.loesung[z.id])));
    });
    if (part.type === "aussagen") for (let i = 1; i <= part.n; i++) {
      const r = (a && a[i]) || {};
      box.append(h("div", { class: "lp-ans" }, h("strong", {}, "Aussage " + i + ": "), (r.a || "").trim() || h("span", { class: "empty" }, "(leer)"),
        h("br"), h("strong", {}, "Beleg: "), (r.b || "").trim() || h("span", { class: "empty" }, "(leer)")));
    }
    if (part.type === "texte") part.felder.forEach((f) => box.append(ans((f.vor ? f.vor : "") + ((a && a[f.id]) || ""))));

    if (k.muster) k.muster.forEach((m) => box.append(h("div", { class: "lp-sol" }, m)));
    box.append(h("div", { class: "lp-hint" }, k.hinweis));

    const sc = (lp.scores[fid(file)] || {})[part.id] || {};
    if (k.art === "manuell") {
      const crit = h("div", { class: "crit" });
      k.kriterien.forEach((c) => {
        const seg = h("span", { class: "seg" });
        for (let v = 0; v <= c.max; v++) seg.append(h("button", { type: "button", class: sc[c.id] === v ? "on" : null,
          onclick: () => { setScore(file, part.id, c.id, sc[c.id] === v ? null : v); lpRender(); } }, String(v)));
        crit.append(h("span", {}, c.label + " "), seg);
      });
      box.append(crit);
    } else {
      const inp = h("input", { type: "number", step: "0.5", min: "0", max: String(k.max), class: "ovr", value: s.overridden ? String(s.pts) : "" , placeholder: fmt(s.auto),
        onchange: (e) => { const v = e.target.value === "" ? null : Math.max(0, Math.min(k.max, parseFloat(e.target.value))); setScore(file, part.id, "ovr", Number.isFinite(v) ? v : null); lpRender(); } });
      box.append(h("div", { class: "crit" }, h("span", { class: "muted" }, "automatisch " + fmt(s.auto) + " P." + (s.pruefen ? " – bitte prüfen" : "") + " · überschreiben:"), inp));
    }
    return box;
  }

  function lpKind(root) {
    const files = lp.files.slice().sort((a, b) => (a.stufe + a.klasse + a.nachname + a.vorname).localeCompare(b.stufe + b.klasse + b.nachname + b.vorname, "de"));
    const i = files.findIndex((f) => fid(f) === lp.view.id);
    const file = files[i];
    if (!file) { lp.view = { mode: "home" }; return lpRender(); }
    const s = scoreFile(file), st = lp.test.stufen[file.stufe];
    root.append(h("div", { class: "kid-nav" },
      h("button", { type: "button", class: "btn btn-small", disabled: i <= 0 ? true : null, onclick: () => { lp.view.id = fid(files[i - 1]); lpRender(); } }, "← vorheriges Kind"),
      h("strong", {}, file.nachname + " " + file.vorname + " · " + file.klasse),
      h("span", {}, fmt(s.total) + " / " + s.max + " P. · Note " + (s.pending ? "(" + nf(s.note) + ", vorläufig)" : nf(s.note))),
      h("button", { type: "button", class: "btn btn-small", disabled: i >= files.length - 1 ? true : null, onclick: () => { lp.view.id = fid(files[i + 1]); lpRender(); } }, "nächstes Kind →")));
    st.aufgaben.forEach((auf) => auf.parts.forEach((part) => root.append(lpPart(file, part, auf, false))));
    const sb = lp.test.selbst, a = file.selbst || {};
    const lab = (q, v) => { if (!v) return "–"; const i2 = v.charCodeAt(0) - 97; return v + ") " + (q.optionen[i2] || ""); };
    root.append(h("div", { class: "lp-part" }, h("h3", {}, "Selbsteinschätzung"),
      h("div", { class: "lp-ans" }, sb.links.frage + " " + lab(sb.links, a.links)),
      h("div", { class: "lp-ans" }, sb.rechts.frage + " " + lab(sb.rechts, a.rechts)),
      h("div", { class: "muted" }, "Schrift: Stufe " + ((file.schrift && file.schrift.stufe) || "?") + (file.schrift && file.schrift.leseschrift ? ", Leseschrift" : "")
        + " · begonnen " + new Date(file.started).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" })
        + (file.submittedAt ? ", abgegeben " + new Date(file.submittedAt).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit" }) : ""))));
  }

  function lpTeil(root) {
    const stu = lp.view.stufe, st = lp.test.stufen[stu];
    let auf, part;
    st.aufgaben.forEach((x) => x.parts.forEach((p) => { if (p.id === lp.view.part) { auf = x; part = p; } }));
    const files = lp.files.filter((f) => f.stufe === stu).sort((a, b) => (a.klasse + a.nachname + a.vorname).localeCompare(b.klasse + b.nachname + b.vorname, "de"));
    const k = lp.key.stufen[stu].teile[part.id];
    root.append(h("h2", {}, stu + ". Klasse · Aufgabe " + auf.nr + " " + auf.titel + (part.erweitert ? " · erweitert" : "")),
      h("p", {}, part.prompt),
      h("div", { class: "lp-part" }, k.muster.map((m) => h("div", { class: "lp-sol" }, m)), h("div", { class: "lp-hint" }, k.hinweis)));
    files.forEach((f) => { const b = lpPart(f, part, auf, true); b.querySelectorAll(".lp-sol, .lp-hint").forEach((x) => x.remove()); root.append(h("div", { class: "kid-block" }, b)); });
  }

  /* --- Export --- */
  function csvCell(v) { const s = String(v == null ? "" : v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  $("#lp-csv").onclick = () => {
    const lines = [];
    ["5", "6"].forEach((stu) => {
      const st = lp.test.stufen[stu];
      const files = lp.files.filter((f) => f.stufe === stu).sort((a, b) => (a.klasse + a.nachname + a.vorname).localeCompare(b.klasse + b.nachname + b.vorname, "de"));
      if (!files.length) return;
      lines.push(["Stufe", "Klasse", "Nachname", "Vorname", ...st.aufgaben.map((a) => "A" + a.nr + " (/" + a.pkt + ")"), "Total", "Max", "Note", "Status"].join(";"));
      files.forEach((f) => {
        const s = scoreFile(f);
        lines.push([stu, f.klasse, f.nachname, f.vorname, ...s.perA.map((x) => String(x.pts).replace(".", ",")), String(s.total).replace(".", ","), s.max,
          nf(s.note).replace(".", ","), s.pending ? "vorläufig" : s.pruefen ? "prüfen" : "fertig"].map(csvCell).join(";"));
      });
      lines.push("");
    });
    saveText("﻿" + lines.join("\r\n"), "LK-CH-Geschichte_Resultate.csv", "text/csv;charset=utf-8");
  };
  $("#lp-backup").onclick = () => saveText(JSON.stringify({ format: "lkch-sicherung-1", version: DATA.version, files: lp.files, scores: lp.scores, set: lp.set }),
    "LK-CH-Geschichte_Sicherung_" + new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-") + ".json", "application/json");
  $("#lp-restore").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const o = JSON.parse(await f.text());
      if (o.format !== "lkch-sicherung-1") throw new Error();
      if (!(await confirmBox("Sicherung laden?", "Abgaben und Bewertungen in diesem Browser werden durch die Sicherung ersetzt.", "Laden", "Abbrechen"))) return;
      lp.files = o.files || []; lp.scores = o.scores || {}; lp.set = Object.assign(lp.set, o.set || {}); lpSave(); lpRender();
    } catch (err) { confirmBox("Nicht lesbar", "Das ist keine Sicherungsdatei dieser LK.", "OK", ""); }
    e.target.value = "";
  };
  function saveText(text, name, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = h("a", { href: url, download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /* ---------- Start ---------- */
  applySettings();
  show("s-code");
  $("#code").focus();
  // Für Tests/Vorschau: #lp öffnet direkt die LP-Anmeldung
  if (location.hash === "#lp") { show("s-lp-login"); $("#lpcode").focus(); }
})();
