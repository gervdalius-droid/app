/* ============================================================
   Dėdės Baldai — pradžios gidas (startup tutorial) for every app.
   Load once per app:  <script src="/hub/shared/tutorial.js" defer></script>

   The same idea as the worxmax "Getting started" guide:
     1. a short welcome (three screens) the first time someone opens the app;
     2. a round "Pradžia" button (progress ring) that opens a step-by-step
        checklist: what to do, in which order, with the app's own button names;
     3. "Parodyti kur" highlights the real button on the screen, and
        "Vesk mane" walks through every step one by one;
     4. steps tick themselves when the app shows they are done (parts loaded,
        a cabinet added, a layout made…); the rest can be marked by hand.
   The app is found by its address; each app's steps are in APPS below.
   Button names in the steps are read from the screen ([[selector||fallback]]),
   so they match the app's language (LT / EN).
   What was seen and ticked is kept on this device (localStorage).
   Open again: the round button, ?gidas=1 in the address, or DBTutorial.open().
   Start over: ?gidas=reset, or "Pradėti iš naujo" at the bottom of the list.
   Written in ES5 so it runs on old workshop tablets too.
   ============================================================ */
(function () {
  "use strict";
  if (window.DBTutorial || !document.querySelector || !window.JSON) return;

  /* ---------------- helpers ---------------- */
  var D = document, HTML = D.documentElement;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function vis(e) {
    if (!e || !e.getBoundingClientRect) return false;
    var r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false;
    var s = window.getComputedStyle(e); return s.visibility !== "hidden" && s.display !== "none" && s.opacity !== "0";
  }
  function txt(e) { return String((e && (e.innerText || e.textContent)) || "").replace(/\s+/g, " ").trim(); }
  /* A place on the screen: "css selector", or "css selector@@regex" (the first visible match whose
     text or title matches), or a function returning an element. Several, separated by " ;; ". */
  function find(spec) {
    if (!spec) return null;
    if (typeof spec === "function") { try { return spec() || null; } catch (e) { return null; } }
    var alts = String(spec).split(" ;; ");
    for (var a = 0; a < alts.length; a++) {
      var parts = alts[a].split("@@"), re = null, list;
      if (parts[1]) { try { re = new RegExp(parts[1], "i"); } catch (e) { re = null; } }
      try { list = D.querySelectorAll(parts[0]); } catch (e) { list = []; }
      for (var i = 0; i < list.length; i++) {
        var el = list[i];
        if (el.closest && el.closest(".dbt-ui")) continue;
        if (!vis(el)) continue;
        if (re && !re.test(txt(el)) && !re.test(el.getAttribute("title") || "\u0000") && !re.test(el.getAttribute("aria-label") || "\u0000")) continue;
        return el;
      }
    }
    return null;
  }
  function nth(sel, i) { var l = D.querySelectorAll(sel), v = []; for (var k = 0; k < l.length; k++) if (vis(l[k])) v.push(l[k]); return v[i] || null; }
  function isOn(el) { return !!(el && (/\b(on|active|sel|selected|cur|current)\b/.test(el.className || "") || el.getAttribute("aria-selected") === "true" || el.getAttribute("aria-current"))); }
  function click(spec) { var el = find(spec); if (el) { try { el.click(); } catch (e) {} } return !!el; }
  function num(s) { var m = String(s || "").match(/(\d+)\s*$/); return m ? +m[1] : 0; }
  // the button name as it reads on the screen now (or the fallback)
  function label(spec, fb) {
    var el = find(spec), t = "";
    if (el && !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) {
      // the first real line: no step numbers or count badges, no second line of description
      var ls = String(el.innerText || el.textContent || "").split(/\n/), k;
      for (k = 0; k < ls.length; k++) { var l = ls[k].replace(/\s+/g, " ").trim(); if (l && /[A-Za-z\u00C0-\u024F]/.test(l)) { t = l; break; } }
      if (!t) t = txt(el);
      t = t.replace(/^\d+\s+(?=\D)/, "").replace(/\s+\d+$/, "");
    }
    if (t.length > 44) t = t.slice(0, 42) + "…";
    return t || fb || "";
  }
  // [[selector||fallback]] → the live button name; [[Plain text]] → a key-like name
  function rich(s) {
    return esc(s).replace(/\[\[(.+?)\]\]/g, function (m, inner) {
      inner = inner.replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
      var p = inner.split("||");
      return '<b class="dbt-k">' + esc(p.length > 1 ? label(p[0], p[1]) : p[0]) + "</b>";
    });
  }
  function store() { try { return window.localStorage; } catch (e) { return null; } }
  function sess() { try { return window.sessionStorage; } catch (e) { return null; } }

  /* ---------------- icons ---------------- */
  var I = {
    tick: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    chev: '<path d="M9 6l6 6-6 6"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    file: '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/>',
    box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    print: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
    check: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11"/>',
    cloud: '<path d="M7 18a5 5 0 1 1 1.6-9.7A6 6 0 0 1 20 11a3.5 3.5 0 0 1-.5 7z"/>',
    euro: '<path d="M18 6.5A7 7 0 1 0 18 17.5"/><path d="M4 10h10M4 14h10"/>',
    ruler: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
    scan: '<path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4"/><path d="M7 12h10"/>',
    drill: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/>',
    cursor: '<path d="M5 3l14 8-6 1.5L10 19z"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/>'
  };
  function svg(k, cls) { return '<svg class="' + (cls || "dbt-i") + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (I[k] || "") + "</svg>"; }

  /* ---------------- the apps ---------------- */
  // Each step: id, g (group), t (title), d (one line why), b (instructions), show (where it is),
  // open (how to get there), check (done by itself when true), opt (optional).
  var stageOn = function (sel, i) { return function () { return isOn(nth(sel, i)); }; };
  var FLOW = [["offer", "Pasiūlymai"], ["builder", "Spintelių kūrėjas"], ["brezinys", "Brėžiniai"], ["nesting", "Nesting"], ["cnc", "CNC · XXL · DXF"], ["shopflow", "ShopFlow"], ["invoices", "Sąskaitos"]];
  var APPS = {};

  /* ---- Nesting ---- */
  var NX = {
    parts: "#ux-step-parts ;; .ux-mini-step", mats: "#ux-step-materials ;; .ux-mini-step@@^2$", cut: "#ux-step-cutting ;; .ux-mini-step@@^3$",
    exportView: ".ux-view@@Export|Eksport ;; .ux-view@@print|spaud"
  };
  APPS.nesting = {
    name: "Nesting", flow: "nesting",
    intro: "Detalių išdėstymas plokštėse. Įkeliate detalių sąrašą, pasirenkate plokštes ir gaunate pjovimo planą, CNC programas ir etiketes.",
    points: [
      ["file", "Detalės iš SWOOD ar Spintelių kūrėjo", "Excel (ReportLists), CSV arba DXF failas. Vieną detalę galima įvesti ir ranka."],
      ["layers", "Trys žingsniai", "Detalės → Medžiagos → Pjovimas, tada vienas mygtukas sudeda detales į lapus."],
      ["print", "Viskas gamybai", ".nc programos, DXF, pjovimo plano PDF, QR etiketės ir ShopFlow užsakymas."]
    ],
    ready: function () { return !!D.getElementById("ux-step-parts") || !!D.querySelector(".ux-mini-step"); },
    steps: [
      { id: "parts", g: "Paruoškite pjovimą", t: "Įkelkite detales", d: "Detalių sąrašas iš SWOOD, Spintelių kūrėjo, CSV ar DXF.",
        show: "#dropz ;; .btn.bp@@Import|Įkelti", open: function () { click("#ux-step-parts"); },
        check: function () { return !!(window.parts && window.parts.length); },
        b: ["Žingsnyje [[#ux-step-parts||1 Detalės]] spustelėkite laukelį [[#dropz||Pasirinkite failus]] arba nutempkite failą ant jo.",
          "Tinka SWOOD „ReportLists to Excel“ (.xlsx / .xlsm), CSV (šabloną atsisiųsite su [[.imp-tool@@CSV||CSV template]]) ir DXF.",
          "Iš Spintelių kūrėjo: skiltyje Gamyba atsisiųskite detalių sąrašą (.xlsx) ir įkelkite čia.",
          "Vieną detalę įvesite ranka: pavadinimas, medžiaga, ilgis, plotis, kiekis — ir Enter."] },
      { id: "review", g: "Paruoškite pjovimą", t: "Patikrinkite medžiagas ir kraštus", d: "Kad kiekviena detalė būtų ant tinkamos plokštės.",
        show: "button.btn.bs@@🎨", open: function () { click("#ux-step-parts"); },
        b: ["Peržiūrėkite sąrašą: medžiaga, ilgis, plotis, kiekis ir klijuojami kraštai.",
          "[[button.btn.bs@@🎨||🎨 Medžiaga visoms detalėms]] pakeičia medžiagą iš karto visoms (ar pagal pavadinimą).",
          "[[button.btn.bs@@▭||▭ Kraštai visoms detalėms]] — kraštų klijavimas visoms detalėms.",
          "Detalės su ta pačia tekstūra (pvz. fasadų eilė) sudedamos į tekstūros grupes."] },
      { id: "boards", g: "Paruoškite pjovimą", t: "Pridėkite plokštes", d: "Kiekvienam dekorui ir storiui — lakšto dydis ir kaina.",
        show: ".sec-add-board@@＋|\\+ ;; " + NX.mats, open: function () { click(NX.mats); },
        check: function () { return !!(window.boards && window.boards.length); },
        b: ["Žingsnyje [[#ux-step-materials||2 Medžiagos]] spauskite [[.sec-add-board@@＋||＋ Pridėti plokštę]] — pvz. 2800 × 2070 × 18.",
          "Dydį, storį, kryptį ir €/m² paimsite iš [[.sec-add-board@@€||€ Kainynas]], likučius — iš [[.sec-add-board@@📦||📦 Sandėlis]].",
          "Atraižą (DXF) panaudosite su [[.sec-add-board@@♻||♻ Scrap]].",
          "Pažymėkite tekstūros kryptį — tada detalės nebus pasuktos skersai."] },
      { id: "cut", g: "Paruoškite pjovimą", t: "Nustatykite pjovimą", d: "Staklės, pjūvio plotis ir krašto apipjovimas.",
        show: "#machine-mode ;; " + NX.cut, open: function () { click(NX.cut); },
        check: function () { return vis(D.getElementById("machine-mode")); },
        b: ["Žingsnyje [[#ux-step-cutting||3 Pjovimas]] pasirinkite: CNC freza, formatinis pjūklas ar abu.",
          "Patikrinkite pjūvio plotį (kerf) ir krašto apipjovimą (trim): CNC frezai Ø12 — apie 13 mm.",
          "„Detalės ilgis išilgai lakšto“ laiko tekstūrą teisinga kryptimi."] },
      { id: "gen", g: "Paruoškite pjovimą", t: "Sugeneruokite išdėstymą", d: "Detalės sudedamos į lapus, matosi užpildymas ir atliekos.",
        show: "#ux-generate ;; .ux-mini-gen",
        check: function () { return !!(window.layouts && window.layouts.length); },
        b: ["Spauskite [[#ux-generate||Generuoti išdėstymą]].",
          "Kairėje — lapų sąrašas: procentas rodo, kiek lapas užpildytas.",
          "Detalę galite pertempti pele; [[#undoBtn||↶]] atšaukia (Ctrl+Z).",
          "„More“ meniu sujungia beveik tuščius lapus ir randa didžiausią atraižą."] },
      { id: "export", g: "Atiduokite į gamybą", t: "Atsisiųskite programas ir PDF", d: ".nc programos, DXF ir pjovimo planas vienu ZIP.",
        show: ".bdl@@ZIP ;; " + NX.exportView, open: function () { click(NX.exportView); },
        check: function () { return !!find(".bdl"); },
        b: ["Atverkite [[" + NX.exportView + "||Eksportas ir spausdinimas]].",
          "Pasirinkite įrankį (pvz. Leitz deimantas Ø12) ir spauskite [[.bdl@@ZIP||⬇ Download ZIP]]: jame NC/ ir DXF/ aplankai bei pjovimo plano PDF.",
          "[[button.btn.bs@@🖨||🖨 Print PDF]] — pjovimo planas cechui."] },
      { id: "labels", g: "Atiduokite į gamybą", t: "Atspausdinkite etiketes", d: "Kiekviena detalė gauna etiketę su QR kodu.",
        show: ".v2-tool@@Label|Etiket ;; .ux-view@@Sheet|Lap", open: function () { if (!find(".v2-tool@@Label|Etiket")) click(".ux-view"); },
        b: ["Lapo vaizde spauskite [[.v2-tool@@Label|Etiket||Labels]] ir atspausdinkite.",
          "ShopFlow stotyse darbuotojai skenuoja šias etiketes — detalė pereina į kitą stotį.",
          "„Which labels did not print“ parodo, kurių etikečių trūksta ir kuriame lape."] },
      { id: "shop", g: "Atiduokite į gamybą", t: "Sukurkite ShopFlow užsakymą", d: "Detalės atsiranda gamybos lentoje.",
        show: "button.btn.bs@@ShopFlow", open: function () { click(NX.exportView); },
        b: ["Eksporto lange spauskite [[button.btn.bs@@ShopFlow||🏭 ShopFlow order]].",
          "Jei plokštės imtos iš sandėlio, [[button.btn.bp@@📤||📤 Naudoti iš sandėlio]] nurašo likučius."] },
      { id: "hist", g: "Atiduokite į gamybą", t: "Raskite ankstesnį projektą", d: "Projektas saugomas pats.",
        show: "button.btn.bs@@🗂",
        check: function () { var h = D.getElementById("hist-overlay"); return !!(h && /\bopen\b/.test(h.className)); },
        b: ["[[button.btn.bs@@🗂||🗂 Istorija]] atveria ankstesnius projektus.",
          "[[button.btn.bs@@🆕||🆕 Naujas]] pradeda naują — dabartinis lieka istorijoje.",
          "Kalbą (LT / EN) pakeisite viršuje."] }
    ]
  };

  /* ---- Spintelių kūrėjas (builder) ---- */
  var BX = { stage: function (i) { return function () { return nth(".nv-stage", i); }; } };
  APPS.builder = {
    name: "Spintelių kūrėjas", flow: "builder",
    intro: "Spintelių projektavimas. Įvedate matmenis — gaunate 3D modelį, patikrą, detalių sąrašą, .XXL programas ir brėžinius.",
    points: [
      ["box", "Viena spintelė — visi failai", "Iš tų pačių skaičių: 3D, detalės, kraštai, programos ir brėžiniai."],
      ["check", "Patikra prieš gamybą", "Programų negausite, kol neperžiūrėsite to, kas stabdo."],
      ["cloud", "Saugoma debesyje", "Prisijungus vardu ir PIN projektas atsidaro bet kuriame kompiuteryje."]
    ],
    ready: function () { return !!find(".nv-stage ;; #np-name ;; .nv-btn"); },
    steps: [
      { id: "proj", g: "Sukurkite projektą", t: "Sukurkite projektą", d: "Pavadinimas, korpuso ir fasadų medžiagos.",
        show: "#np-name ;; #projname", check: function () { return !!D.getElementById("projname"); },
        b: ["Pradžios ekrane įrašykite projekto pavadinimą — juo vadinamos CNC programos (pvz. VIRTUVE_JONAITIS).",
          "Įveskite korpuso, fasadų ir kraštų medžiagas — jos tinka visoms spintelėms.",
          "Spauskite [[.nv-btn.pri@@Sukurti|Create||Sukurti projektą →]]. Norite pasibandyti — [[.nv-btn@@pavyzd|sample||Atidaryti pavyzdį]].",
          "Projektą iš Pasiūlymų programos įkelsite su [[.nv-btn@@pasiūlym|offer||Įkelti iš pasiūlymų programos]] (.json)."] },
      { id: "cab", g: "Sukurkite projektą", t: "Pridėkite spintelę", d: "Tipas, dydis, vidus, korpusas, medžiagos.",
        show: ".nve-new", open: function () { click(BX.stage(0)); },
        check: function () { return D.querySelectorAll(".nve-card").length > 0; },
        b: ["Žingsnyje [[" + ".nv-stage@@Spintel|Cabinet" + "||1 Spintelės]] spauskite [[.nve-new||＋ Nauja spintelė]] ir pasirinkite tipą.",
          "Skirtuke [[.nve-tab@@Dydis|Size||Dydis]] įrašykite plotį, aukštį ir gylį.",
          "Toliau eikite skirtukais su [[#nve-next||Toliau →]]: Vidus, Korpusas, Medžiagos… Varnelė rodo, kas jau peržiūrėta.",
          "Gerą spintelę išsaugokite su [[#nve-lib||☆ Į biblioteką]] — kitą kartą pridėsite vienu paspaudimu."] },
      { id: "view", g: "Sukurkite projektą", t: "Apžiūrėkite 3D ir brėžinį", d: "Ar viskas stovi savo vietose.",
        show: "#nve-view-3d ;; #nve-view-front",
        check: function () { return isOn(D.getElementById("nve-view-front")); },
        b: ["Viršuje perjunkite [[#nve-view-3d||3D]] ir [[#nve-view-front||Brėžinys]].",
          "[[button@@^Be fasadų$|^No fronts$||Be fasadų]] parodo vidų, slankiklis „Atidarymas“ atidaro duris ir stalčius.",
          "Furnitūrą ir matmenis galite įjungti ar išjungti."] },
      { id: "layout", g: "Sukurkite projektą", t: "Išdėstykite spinteles", d: "Nebūtina: spintelės sienoje kaip kliento brėžinyje.", opt: true,
        show: BX.stage(1), check: stageOn(".nv-stage", 1),
        b: ["[[" + ".nv-stage@@Išdėst|Layout" + "||2 Išdėstymas]] — sudėkite spinteles į sieną.",
          "Šis žingsnis nebūtinas: gamybai užtenka spintelių."] },
      { id: "chk", g: "Paruoškite gamybai", t: "Pereikite patikrą", d: "Kas stabdo programas — peržiūrėkite ir patvirtinkite.",
        show: BX.stage(2),
        check: function () { var s = nth(".nv-stage", 2); return !!(s && D.querySelectorAll(".nve-card").length && !num(txt(s).replace(/^\d+\s*/, ""))); },
        b: ["[[" + ".nv-stage@@Patikr|Check" + "||3 Patikra]]: „Stabdo“ — be to nebus programų, „Įspėjimai“ — verta pažiūrėti.",
          "Prie kiekvieno punkto spauskite [[.nv-btn@@patvirtinti|approve||Peržiūrėti ir patvirtinti]] arba [[.nv-btn@@spintel|cabinet||Atidaryti spintelę →]] ir pataisykite.",
          "Šis žingsnis pasižymi pats, kai neliks nieko laukiančio."] },
      { id: "prod", g: "Paruoškite gamybai", t: "Atsisiųskite programas ir sąrašą", d: ".XXL programos, detalių sąrašas Nesting'ui ir brėžiniai.",
        show: BX.stage(3), check: stageOn(".nv-stage", 3),
        b: ["[[" + ".nv-stage@@Gamyb|Produc" + "||4 Gamyba]] → „Detalės ir programos“: visos .XXL iš karto arba po vieną spintelę.",
          "„Plokštės“ — detalių sąrašas (.xlsx) Nesting programai: pjovimui ir etiketėms.",
          "„Brėžiniai“ — surinkimo ir detalių lapai cechui."] },
      { id: "shop", g: "Paruoškite gamybai", t: "Perduokite į ShopFlow", d: "Užsakymas su detalėmis ir furnitūra.",
        show: "button@@ShopFlow", open: function () { click(BX.stage(3)); },
        b: ["Gamyboje spauskite [[button@@ShopFlow||↗ Į ShopFlow gamybą]].",
          "Pagamintas projektas užrakinamas, kad niekas netyčia nepakeistų."] },
      { id: "save", g: "Paruoškite gamybai", t: "Išsaugokite ir prisijunkite", d: "Kad projektas atsidarytų ir kitame kompiuteryje.",
        show: "#nvf-save ;; #nvf-file",
        b: ["[[#nvf-save||Išsaugoti]] arba Ctrl+S.",
          "Prisijungę vardu ir PIN ([[button@@☁||☁ Prisijungti]]) saugosite debesyje.",
          "[[#nvf-file||Failas]] — eksportas (.json), atsarginė kopija ir kiti projektai."] }
    ]
  };

  /* ---- Pasiūlymai (offer) and Brėžiniai (the same page without prices) ---- */
  var OX = { st: function (i) { return function () { return nth(".ot-stage", i); }; } };
  var cabCount = function () { var s = nth(".ot-stage", 0); return num(txt(s)) || D.querySelectorAll(".ows-cardb").length; };
  var importLine = "Įkelkite: [[#bldBtn2 ;; #bldBtn||🔗 Iš Spintelių kūrėjo]], [[#stepBtn2 ;; #stepBtn||🧊 STEP failas]] (SolidWorks) arba [[#bldBtn3 ;; #bldBtn4||📄 Projekto failas (.json)]].";
  APPS.brezinys = {
    name: "Brėžiniai", flow: "brezinys",
    intro: "Brėžiniai cechui ir klientui. Įkeliate spinteles iš Spintelių kūrėjo, SolidWorks STEP ar .json failo ir gaunate surinkimo bei detalių lapus PDF.",
    points: [
      ["box", "Spintelės iš bet kur", "Spintelių kūrėjas, SolidWorks STEP, .json — arba tipinė spintelė."],
      ["layers", "Baldai sienoje", "Sienos, langai, durys, rozetės ir vanduo patenka į brėžinius."],
      ["print", "A3 / A4 PDF", "Surinkimo, detalių ir klientui skirti lapai — vienu paspaudimu."]
    ],
    ready: function () { return !!D.querySelector(".ot-stage"); },
    steps: [
      { id: "import", g: "Įkelkite projektą", t: "Įkelkite spinteles", d: "Iš Spintelių kūrėjo, STEP ar .json failo.",
        show: "#bldBtn2 ;; #bldBtn ;; .opk", open: function () { click(OX.st(0)); }, check: function () { return cabCount() > 0; },
        b: [importLine, "Arba pradėkite nuo tipinės spintelės (pvz. Durų spintelė) ir pakeiskite matmenis."] },
      { id: "cabs", g: "Įkelkite projektą", t: "Patikrinkite spinteles", d: "Matmenys, tipas ir vidus.",
        show: ".ows-new ;; .ows-cardb", open: function () { click(OX.st(0)); },
        b: ["[[.ot-stage||1 Spintelės]]: matmenis keiskite spustelėję skaičius brėžinyje.",
          "Tipas — Pastatoma, Pakabinama, Aukšta; viduje — stalčiai, durys, lentynos.",
          "[[.ows-new||＋ Nauja spintelė]] prideda dar vieną, ⧉ — kopija."] },
      { id: "room", g: "Įkelkite projektą", t: "Sudėkite baldus", d: "Spintelės sienoje — iš priekio ir plane.",
        show: OX.st(1), check: stageOn(".ot-stage", 1),
        b: ["Atverkite antrą žingsnį [[.ot-stage@@Bald|Furn||2 Baldai]].",
          "Pridėkite sienas, langus, duris, rozetes ir vandens taškus — jie bus brėžiniuose.",
          "„Be fasadų“ parodo korpusus."] },
      { id: "drw", g: "Brėžiniai", t: "Atsisiųskite brėžinius", d: "Surinkimo, detalių ar klientui — A3 arba A4.",
        show: OX.st(2), check: stageOn(".ot-stage", 2),
        b: ["Atverkite [[.ot-stage@@Brėž|Draw||3 Brėžiniai]].",
          "Pasirinkite: „Surinkimo brėžiniai“, „Detalių brėžiniai“ arba „Klientui“; tada A3 ar A4.",
          "[[.btn.primary@@PDF||⬇ PDF]] atsisiunčia visus lapus, mažas „PDF“ po miniatiūra — vieną lapą."] },
      { id: "shop", g: "Brėžiniai", t: "Perduokite į ShopFlow", d: "Gamybos užsakymas su brėžiniais.",
        show: "button@@ShopFlow", open: function () { click(OX.st(2)); },
        b: ["Brėžinių lange spauskite [[button@@ShopFlow||📦 Į ShopFlow]]."] },
      { id: "save", g: "Brėžiniai", t: "Išsaugokite", d: "Projektas tas pats kaip Pasiūlymų programoje.",
        show: "#saveBtn",
        b: ["[[#saveBtn||Išsaugoti]] arba Ctrl+S.", "[[#fileBtn||Failas]] — atidaryti, eksportuoti, naujas projektas."] }
    ]
  };
  APPS.offer = {
    name: "Pasiūlymai", flow: "offer",
    intro: "Baldų savikaina ir pasiūlymas klientui. Spintelės, medžiagos ir darbo kaštai — kaina su PVM ir PDF pasiūlymas.",
    points: [
      ["box", "Spintelės arba greitas skaičiavimas", "Tikslus — spintelė po spintelės, „⚡ Greitas“ — virtuvė pagal sekcijas."],
      ["euro", "Savikaina iš kainoraščio", "Medžiagos, furnitūra ir darbo įkainiai vienoje vietoje."],
      ["print", "PDF klientui", "Eilutės, nuotraukos ir galutinė kaina su PVM."]
    ],
    ready: APPS.brezinys.ready,
    steps: [
      { id: "cabs", g: "Suskaičiuokite", t: "Pridėkite spinteles", d: "Tipinės, iš kūrėjo, STEP ar PDF brėžinio.",
        show: ".opk ;; .ows-new", open: function () { click(OX.st(0)); }, check: function () { return cabCount() > 0; },
        b: ["[[.ot-stage||1 Spintelės]]: pasirinkite tipinę spintelę ir pakeiskite matmenis spustelėję skaičius.",
          importLine + " Arba [[#dbImpBtn2 ;; #dbImpBtn||📄 Iš brėžinio (PDF)]].",
          "Kaina rodoma kiekvienoje kortelėje ir viršuje."] },
      { id: "quick", g: "Suskaičiuokite", t: "Arba — greitas skaičiavimas", d: "Virtuvė pagal sekcijas, be detalaus projektavimo.", opt: true,
        show: ".ot-stage.quick", check: function () { return isOn(find(".ot-stage.quick")); },
        b: ["[[.ot-stage.quick||⚡ Greitas]]: įveskite sekcijų ilgius, technika, stalčius ir medžiagas.",
          "„Greitas PDF“ — preliminari kaina klientui per kelias minutes."] },
      { id: "room", g: "Suskaičiuokite", t: "Sudėkite baldus", d: "Nebūtina: kaip spintelės stovės sienoje.", opt: true,
        show: OX.st(1), check: stageOn(".ot-stage", 1),
        b: ["[[.ot-stage@@Bald|Furn||2 Baldai]] — sienos, langai, rozetės; vaizdas iš priekio ir planas."] },
      { id: "boards", g: "Suskaičiuokite", t: "Pridėkite papildomas plokštes", d: "Stalviršiai, sienelės, lentynos ne spintelėse.", opt: true,
        show: OX.st(2), check: stageOn(".ot-stage", 2),
        b: ["[[.ot-stage@@Plokšt|Panel||3 Plokštės]] → „＋ Plokštė“ — matmenys ir medžiaga."] },
      { id: "mats", g: "Suskaičiuokite", t: "Patikrinkite medžiagų kainas", d: "Plokštės, kraštai ir furnitūra.",
        show: OX.st(3), check: stageOn(".ot-stage", 3),
        b: ["[[.ot-stage@@Medžiag|Mater||4 Medžiagos]]: „⤓ Importuoti kainyną“ iš tiekėjo Excel arba „＋ Medžiaga“.",
          "Kaina — €/m², €/lakštas arba €/m (kraštams).", "Furnitūros kainos — bėgeliai, vyriai ir kita."] },
      { id: "costs", g: "Suskaičiuokite", t: "Nustatykite darbo įkainius", d: "Pjovimas, CNC, kraštai, surinkimas.",
        show: OX.st(4), check: stageOn(".ot-stage", 4),
        b: ["[[.ot-stage@@Kaštai|Cost||5 Kaštai]] — operacijų ir kaštų įkainiai. Nustatoma vieną kartą."] },
      { id: "offer", g: "Pasiūlymas", t: "Paruoškite pasiūlymą", d: "Marža, PVM, priedai ir paslaugos.",
        show: OX.st(5), check: stageOn(".ot-stage", 5),
        b: ["[[.ot-stage@@Pasiūl|Offer||6 Pasiūlymas]]: projekto tipas ir šalis (PVM 21 % ar 0 %).",
          "Pilni lakštai ar % atliekų; priedai ir paslaugos — rankenėlės, LED, montavimas, pristatymas.",
          "„Klientui matomas PDF“ — eilutės, nuotraukos, savas tekstas."] },
      { id: "pdf", g: "Pasiūlymas", t: "Atsisiųskite PDF klientui", d: "Pasiūlymas su kaina ir PVM.",
        show: ".btn.primary@@PDF", open: function () { click(OX.st(5)); },
        b: ["Spauskite [[.btn.primary@@PDF||📄 Pasiūlymas klientui (PDF)]].",
          "Klientui sutikus, projektą tęskite Spintelių kūrėjuje — failas tas pats."] },
      { id: "save", g: "Pasiūlymas", t: "Išsaugokite", d: "Kad rastumėte vėliau.",
        show: "#saveBtn", b: ["[[#saveBtn||Išsaugoti]] arba Ctrl+S; [[#fileBtn||Failas]] — atidaryti, eksportuoti, naujas projektas."] }
    ]
  };

  /* ---- CNC Studio ---- */
  var tab = function (re) { return "button@@^(" + re + ")$"; };
  APPS.cnc = {
    name: "CNC Studio", flow: "cnc", side: "left",
    intro: "Programos Volter CNC staklėms: DXF ar nubraižytos formos → įrankio trajektorijos → .nc failas.",
    points: [
      ["ruler", "Darbas iš eilės", "Job → Draw → Toolpaths → Export: viršuje keturi skirtukai."],
      ["drill", "Operacijos", "Kontūras, kišenė, gręžimas, krašto apvalinimas, V nuožula."],
      ["check", "Simuliacija prieš pjovimą", "Pažiūrėkite, ką staklės darys, prieš paleisdami."]
    ],
    ready: function () { return !!find(tab("Job")); },
    steps: [
      { id: "job", g: "Paruoškite darbą", t: "Nustatykite lakštą", d: "Lakšto dydis, storis ir nulinis taškas.",
        show: tab("Job"), open: function () { click(tab("Job")); },
        b: ["Skirtuke [[" + tab("Job") + "||Job]] įrašykite lakšto plotį, aukštį ir storį arba pasirinkite gatavą (2800 × 2070 × 18).",
          "Nustatykite nulinį tašką (Origin) ir saugų Z aukštį.", "Spauskite „Next: add shapes →“."] },
      { id: "draw", g: "Paruoškite darbą", t: "Įkelkite ar nubraižykite formas", d: "DXF iš Nesting, CAD ar SolidWorks.",
        show: "#impDxf ;; " + tab("Draw"), open: function () { click(tab("Draw")); },
        b: ["Skirtuke [[" + tab("Draw") + "||Draw]] spauskite [[#impDxf||Import DXF or 3D…]].",
          "Arba braižykite: Line, Rectangle, Circle, Arc; keiskite su Move, Offset, Fillet.",
          "Iš Nesting lapą perkelsite mygtuku „→ CNC Studio“ — su visomis skylėmis ir kontūrais."] },
      { id: "paths", g: "Paruoškite darbą", t: "Pridėkite trajektorijas", d: "Ką pjauti, kokiu įrankiu ir kokiu gyliu.",
        show: tab("Toolpaths"), open: function () { click(tab("Toolpaths")); },
        b: ["Skirtuke [[" + tab("Toolpaths") + "||Toolpaths]] pažymėkite formas ir pasirinkite: Profile (išpjauti), Pocket (kišenė), Drill (skylės), Edge round, V-chamfer.",
          "Įrankius ir greičius tvarkysite [[#tools||Tool library]]."] },
      { id: "sim", g: "Paruoškite darbą", t: "Simuliuokite", d: "Patikrinkite prieš pjaudami.",
        show: "button.rb@@Simulate", open: function () { click(tab("Toolpaths")); },
        b: ["[[button.rb@@Simulate||Simulate]] parodo įrankio judėjimą, [[button.rb@@3D View||3D View]] — rezultatą."] },
      { id: "export", g: "Į stakles", t: "Įrašykite .nc", d: "Vienas failas, pagal įrankį ar pagal operaciją.",
        show: tab("Export"), open: function () { click(tab("Export")); },
        b: ["Skirtuke [[" + tab("Export") + "||Export]] pasirinkite failų skaidymą ir spauskite [[button.rb@@Save .nc||Save .nc]].",
          "„Machine format“ — staklių postprocesorius (nustatoma vieną kartą)."] },
      { id: "save", g: "Į stakles", t: "Išsaugokite darbą", d: "Kad galėtumėte pataisyti vėliau.",
        show: "#saveJob", b: ["[[#saveJob||Save job]] arba Ctrl+S; [[#fileBtn||File]] — atidaryti ankstesnį darbą."] }
    ]
  };

  /* ---- XXL Fix ---- */
  APPS.xxl = {
    name: "XXL ašių taisyklė", flow: "cnc",
    intro: "SCM Startech CN Plus programos. SWOOD .XXL pasukama taip, kad ilgoji pusė eitų išilgai X; STEP failas paverčiamas programa; detalę galima sukurti ir ranka.",
    points: [
      ["file", ".XXL ir .STEP", "Nutempkite failus — taisoma iš karto, po vieną ar daug."],
      ["drill", "Skylės ir frezavimai", "STEP faile atpažįstami patys."],
      ["box", "Tiesiai į stakles", "Pasirinkite staklių aplanką — failai įrašomi patys."]
    ],
    ready: function () { return !!D.getElementById("drop"); },
    steps: [
      { id: "drop", g: "Programos", t: "Įkelkite .XXL failus", d: "SWOOD CAM programos staklėms.",
        show: "#drop", check: function () { var l = D.getElementById("list"); return !!(l && l.children.length); },
        b: ["Nutempkite .XXL failus ant laukelio „Vilkite .XXL arba .STEP failus čia“ arba spustelėkite jį.",
          "Programos pasukamos 90°, kad ilgoji pusė eitų išilgai X; sąraše matysite, kas pakeista."] },
      { id: "dl", g: "Programos", t: "Atsisiųskite ar įrašykite į stakles", d: "Visi failai iš karto.",
        show: "#dlall ;; #drawerToggle",
        b: ["[[#dlall||Atsisiųsti visus]] — visi pataisyti failai.",
          "„Daugiau nustatymų“ → „Pasirinkti aplanką“: failai įrašomi tiesiai į staklių aplanką (galima automatiškai)."] },
      { id: "step", g: "Naujos programos", t: "STEP → programa", d: "Detalės STEP failas tampa programa.",
        show: "#siOpen", b: ["[[#siOpen||⬆ STEP → programa]] — įkelkite detalės STEP; skylės ir frezavimai atpažįstami patys."] },
      { id: "new", g: "Naujos programos", t: "Nauja detalė ranka", d: "Kai failo nėra.",
        show: "#pbOpen", b: ["[[#pbOpen||＋ Nauja detalė]] — įveskite matmenis, skyles ir frezavimus."] },
      { id: "set", g: "Naujos programos", t: "Nustatymai", d: "Medžiagos storis, pavadinimai, aplankas.",
        show: "#drawerToggle", b: ["„Daugiau nustatymų“ — pakeisti medžiagos storį, failų pavadinimų priešdėlį ir staklių aplanką."] }
    ]
  };

  /* ---- Braižyklė (cad) and DXF redaktorius (cad/draft.html) ---- */
  APPS.cad = {
    name: "Braižyklė", flow: "cnc",
    intro: "2.5D braižyklė: nubraižykite detalę, nurodykite storį ir medžiagą, pažiūrėkite 3D ir išsaugokite DXF.",
    points: [
      ["ruler", "Raidės — įrankiai", "L linija, R stačiakampis, C apskritimas, D matmuo…"],
      ["box", "2D ir 3D kartu", "Mygtukas „Abu“ rodo brėžinį ir 3D greta."],
      ["file", "DXF, SVG, PNG", "Įrašykite Nesting'ui, CNC ar klientui."]
    ],
    ready: function () { return !!D.getElementById("bNew"); },
    steps: [
      { id: "draw", g: "Braižykite", t: "Nubraižykite kontūrą", d: "Linijos, stačiakampiai, apskritimai.",
        show: "button@@^R$", b: ["Įrankiai kairėje: [[L]] linija, [[R]] stačiakampis, [[C]] apskritimas, [[A]] lankas.",
          "Matmenis įveskite klaviatūra; trauka prie galų ir vidurio padeda pataikyti."] },
      { id: "edit", g: "Braižykite", t: "Pataisykite", d: "Apvalinimas, nuožulna, apkirpimas, kopija.",
        show: "button@@^F$", b: ["[[F]] suapvalina kampą (spindulys — „Suapvalinimas R“), [[H]] nuožulna, [[T]] apkirpti, [[O]] ekvidistantė.",
          "[[M]] perkelti, [[K]] kopijuoti, [[X]] veidrodis, [[W]] sukti."] },
      { id: "dims", g: "Braižykite", t: "Matmenys ir storis", d: "Kad būtų aišku cechui.",
        show: "#thick", b: ["[[D]] — matmuo, [[E]] — pamatuoti.", "Dešinėje įrašykite storį ir medžiagą; sluoksnius pridėsite su „+“."] },
      { id: "3d", g: "Braižykite", t: "Pažiūrėkite 3D", d: "Detalė su storiu.",
        show: "#vs ;; #v3", check: function () { return isOn(D.getElementById("v3")) || isOn(D.getElementById("vs")); },
        b: ["[[#v3||3D]] arba [[#vs||Abu]] — brėžinys ir 3D greta."] },
      { id: "save", g: "Įrašykite", t: "Įrašykite", d: "Projektas ir DXF.",
        show: "#bDxf ;; #bSave", b: ["[[#bSave||Išsaugoti]] — projektas; [[#bDxf||DXF]] — Nesting'ui ar CNC; [[#bSvg||SVG]], [[#bPng||PNG]] — paveikslėlis."] }
    ]
  };
  APPS.dxf = {
    name: "DXF redaktorius", flow: "cnc",
    intro: "DXF brėžinio taisymas be CAD: atidarykite kliento ar SolidWorks DXF, pataisykite ir įrašykite Nesting'ui ar CNC.",
    points: [
      ["cursor", "Spustelėkite ir keiskite", "Pažymėkite figūrą — keiskite dydį, sukite, apvalinkite kampus."],
      ["drill", "Skylės pagal skersmenį", "Visos ⌀5 ar ⌀35 skylės pažymimos vienu paspaudimu."],
      ["file", "DXF R12 arba LWPOLYLINE", "Įrašykite tokį, kokio reikia staklėms."]
    ],
    ready: function () { return !!D.getElementById("bOpen"); },
    steps: [
      { id: "open", g: "Taisykite", t: "Atidarykite DXF", d: "Kliento ar SolidWorks brėžinys.",
        show: "#bOpen", b: ["Spauskite [[#bOpen||Atidaryti]] ir pasirinkite .dxf.", "[[#bIns||Įterpti]] prideda kitą DXF į tą patį lapą."] },
      { id: "sel", g: "Taisykite", t: "Pažymėkite ir pataisykite", d: "Perkelti, sukti, apvalinti, trinti.",
        show: ".tool@@^V", b: ["[[V]] — žymėti; [[M]] perkelti, [[Q]] pasukti, [[S]] mastelis, [[F]] apvalinimas, [[N]] nuožula.",
          "Tai, ko staklės neturi pjauti, ištrinkite (Del).", "[[#bUndo||Atšaukti]] — Ctrl+Z."] },
      { id: "holes", g: "Taisykite", t: "Skylės ir sluoksniai", d: "Tvarkingi sluoksniai — tvarkingos programos.",
        show: ".frow", b: ["Skylių sąraše (pvz. „⌀ 5 × 34“) spustelėkite eilutę — pažymėsite visas tokias skyles.",
          "Sluoksnius įjunkite / išjunkite, keiskite spalvą arba pridėkite naują."] },
      { id: "save", g: "Įrašykite", t: "Įrašykite DXF", d: "Nesting'ui ar CNC Studio.",
        show: "#bSave", b: ["Pasirinkite formatą (DXF R12 · POLYLINE ar LWPOLYLINE) ir spauskite [[#bSave||Įrašyti DXF]].",
          "Nesting'e jį įkelsite kaip detales, CNC Studio — per „Import DXF“."] },
      { id: "keys", g: "Įrašykite", t: "Klavišai ir pelė", d: "Greičiau su klaviatūra.",
        show: "#bHelp", b: ["[[#bHelp||?]] parodo visus klavišus. [[Z]] — visas vaizdas, F8 — orto, F10 — 90°."] }
    ]
  };

  /* ---- ShopFlow (managers' screen) ---- */
  var nav = function (re) { return "button.nav-item@@" + re; };
  var navOn = function (re) { return function () { return isOn(find(nav(re))); }; };
  APPS.shopflow = {
    name: "ShopFlow", flow: "shopflow", bottom: 150,
    intro: "Gamyba vienoje vietoje: užsakymai, detalės stotyse, sandėlis, komanda ir planas.",
    points: [
      ["scan", "Detalės skenuojamos", "Darbuotojas nuskenuoja etiketę — detalė pereina į kitą stotį."],
      ["users", "Kiekvienas su savo PIN", "Darbuotojai jungiasi vardu ir PIN; vadovai mato viską."],
      ["flag", "Kas reikalauja dėmesio", "Vėluojantys užsakymai, trūkstama medžiaga ir užstrigę darbai — vienoje vietoje."]
    ],
    ready: function () { return !!D.querySelector(".nav-item"); },
    steps: [
      { id: "over", g: "Susipažinkite", t: "Apžvalga", d: "Kas vėluoja, ko trūksta, kas ką daro.",
        show: nav("Apžvalga|Overview"), check: navOn("Apžvalga|Overview"),
        b: ["[[" + nav("Apžvalga|Overview") + "||Apžvalga]] — vėluojantys užsakymai, trūkstama medžiaga ir kas dabar dirba.",
          "[[" + nav("dėmes|attention") + "||Reikia dėmesio]] — viskas, kas užstrigo."] },
      { id: "order", g: "Paleiskite užsakymą", t: "Sukurkite užsakymą", d: "Ranka, iš SWOOD ar iš kitų programų.",
        show: "#new-order-btn ;; #swood-btn",
        b: ["[[#new-order-btn||Naujas užsakymas]] — klientas, terminas ir detalės.",
          "[[#swood-btn||Importuoti SWOOD]] — „Report Lists to Excel“ failas su visomis detalėmis.",
          "Užsakymai ateina ir iš Spintelių kūrėjo, Brėžinių bei Nesting („Į ShopFlow“)."] },
      { id: "board", g: "Paleiskite užsakymą", t: "Gamybos lenta", d: "Kur yra kiekvienas užsakymas.",
        show: nav("Gamybos|Board|Production"), check: navOn("Gamybos|Board|Production"),
        b: ["[[" + nav("Gamybos|Board|Production") + "||Gamybos lenta]] — užsakymai pagal stotis: pjovimas, kraštai, gręžimas, surinkimas, pakavimas."] },
      { id: "proj", g: "Paleiskite užsakymą", t: "Projektai", d: "Visi užsakymai su detalėmis ir furnitūra.",
        show: nav("Projekt|Project"), check: navOn("Projekt|Project"),
        b: ["[[" + nav("Projekt|Project") + "||Projektai]] — atidarykite užsakymą: detalės, brėžiniai, furnitūros paėmimo sąrašas."] },
      { id: "scan", g: "Cechas", t: "Skenavimo stotis", d: "Planšetė ar kompiuteris prie staklių.",
        show: nav("Skenav|Scan"), check: navOn("Skenav|Scan"),
        b: ["[[" + nav("Skenav|Scan") + "||Skenavimo stotis]] — atidarykite ją planšetėje prie stoties.",
          "Darbuotojas nuskenuoja detalės QR etiketę (iš Nesting) — detalė pažymima ir pereina toliau.",
          "[[#bench-btn||Darbastalio režimas]] — stambūs mygtukai planšetei prie darbastalio."] },
      { id: "team", g: "Cechas", t: "Komanda", d: "Darbuotojai, jų PIN ir stotys.",
        show: nav("Komanda|Team"), check: navOn("Komanda|Team"),
        b: ["[[" + nav("Komanda|Team") + "||Komanda]] — pridėkite darbuotojus ir jų PIN; tas pats vardas ir PIN tinka ir kitose programose.",
          "[[#cechas-btn||🏭 Cechas]] — kas kur dirba ceche."] },
      { id: "plan", g: "Cechas", t: "Planuoklė ir užduotys", d: "Kas ką daro šią savaitę.",
        show: nav("Planuokl|Planner"), check: navOn("Planuokl|Planner"),
        b: ["[[" + nav("Planuokl|Planner") + "||Planuoklė]] — darbai pagal dienas ir žmones.", "[[" + nav("Užduot|Tasks") + "||Užduotys]] — smulkūs darbai su atsakingu ir terminu."] },
      { id: "stock", g: "Cechas", t: "Sandėlis", d: "Plokštės, kraštai ir furnitūra.",
        show: nav("Sandėl|Stock|Inventory"), check: navOn("Sandėl|Stock|Inventory"),
        b: ["[[" + nav("Sandėl|Stock|Inventory") + "||Sandėlis]] — likučiai ir kiek reikia užsakymams; Nesting juos nurašo pjaunant."] }
    ]
  };

  /* ---- Sąskaitos faktūros (invoices) ---- */
  var inv = function (re) { return "button@@(" + re + ")$"; };
  APPS.invoices = {
    name: "Sąskaitos faktūros", flow: "invoices",
    intro: "PVM sąskaitos faktūros, važtaraščiai, darbo laiko žiniaraščiai ir kas dar skolingas.",
    points: [
      ["file", "Pirkėjas iš registro", "Pradėkite rašyti pavadinimą — rekvizitai užsipildo patys."],
      ["euro", "Skolos vienoje vietoje", "Apžvalgoje matyti neapmokėtos ir vėluojančios sąskaitos."],
      ["cloud", "Atsarginė kopija", "Visos sąskaitos viename faile — vienu paspaudimu."]
    ],
    ready: function () { return !!D.getElementById("btnNewTop"); },
    steps: [
      { id: "seller", g: "Pradžia", t: "Įveskite savo įmonę", d: "Pavadinimas, kodas, PVM kodas, bankas ir logotipas.",
        show: inv("Settings|Nustatymai"), check: function () { return isOn(find(inv("Settings|Nustatymai"))); },
        b: ["Atverkite [[" + inv("Settings|Nustatymai") + "||Nustatymai]] ir užpildykite pardavėjo duomenis (vieną kartą).",
          "Ten pat — numeracijos serija ir PVM tarifas."] },
      { id: "cust", g: "Pradžia", t: "Pirkėjai ir prekės", d: "Kad nereikėtų rašyti kaskart.", opt: true,
        show: inv("Customers|Pirkėjai|Klientai"),
        b: ["[[" + inv("Customers|Pirkėjai|Klientai") + "||Pirkėjai]] ir [[" + inv("Products & services|Prekės ir paslaugos") + "||Prekės ir paslaugos]] — dažnai naudojami įrašai."] },
      { id: "new", g: "Sąskaitos", t: "Išrašykite pirmą sąskaitą", d: "Pirkėjas, eilutės, PVM — ir PDF.",
        show: "#btnNewTop",
        b: ["Spauskite [[#btnNewTop||＋ Nauja sąskaita]] ir pradėkite rašyti pirkėją — duomenys užsipildys iš registro.",
          "Pridėkite eilutes, patikrinkite PVM ir numerį, tada atsispausdinkite ar atsisiųskite PDF."] },
      { id: "way", g: "Sąskaitos", t: "Važtaraštis ir žiniaraštis", d: "Kai jų reikia.", opt: true,
        show: inv("Waybills|Važtaraščiai"),
        b: ["[[" + inv("Waybills|Važtaraščiai") + "||Važtaraščiai]] — prekių gabenimui; [[" + inv("Timesheets|Žiniaraščiai") + "||Žiniaraščiai]] — darbo laikui."] },
      { id: "paid", g: "Sąskaitos", t: "Žymėkite apmokėjimus", d: "Kas dar skolingas.",
        show: inv("Overview|Apžvalga"),
        b: ["Gavę pinigus pažymėkite sąskaitą apmokėta.", "[[" + inv("Overview|Apžvalga") + "||Apžvalga]] rodo neapmokėtas ir vėluojančias."] },
      { id: "backup", g: "Sąskaitos", t: "Pasidarykite atsarginę kopiją", d: "Kartą per mėnesį.",
        show: "#btnExport", b: ["[[#btnExport||Atsarginė kopija]] — visos sąskaitos viename faile; [[#btnImport||Atkurti]] — sugrąžinti."] }
    ]
  };

  /* ---------------- which app is this ---------------- */
  function appId() {
    var p = location.pathname;
    if (/\/cad\/draft(\.html)?$/.test(p)) return "dxf";
    var m = p.match(/\/(nesting|builder|design|brezinys|offer-test|offer|cad|cnc|xxl-fix|shopflow-app|invoices)\/(index\.html)?$/);
    if (!m) return null;
    return { design: "builder", "offer-test": "offer", "xxl-fix": "xxl", "shopflow-app": "shopflow" }[m[1]] || m[1];
  }
  var ID = appId(), A = ID && APPS[ID];
  if (!A) return;

  /* ---------------- state ---------------- */
  var KEY = "dbt.v1." + ID, W = { panel: false, open: "", toast: "", guide: -1, spot: null, wel: 0, started: false, prev: null };
  function st() { var s = store(); try { return JSON.parse((s && s.getItem(KEY)) || "{}") || {}; } catch (e) { return {}; } }
  function save(patch) {
    var s = st(), k;
    for (k in patch) if (patch.hasOwnProperty(k)) {
      if (patch[k] && typeof patch[k] === "object") { s[k] = s[k] || {}; for (var j in patch[k]) if (patch[k].hasOwnProperty(j)) s[k][j] = patch[k][j]; }
      else s[k] = patch[k];
    }
    try { store().setItem(KEY, JSON.stringify(s)); } catch (e) {}
    return s;
  }
  function steps() {
    var s = st(), done = s.done || {}, S = [], i;
    for (i = 0; i < A.steps.length; i++) {
      var x = A.steps[i], o = {}; for (var k in x) if (x.hasOwnProperty(k)) o[k] = x[k];
      o.i = i; o.auto = !!(s.auto || {})[x.id]; o.hand = done[x.id] === true; o.done = o.auto || o.hand;
      if (done[x.id] === false) { o.done = false; o.auto = false; }
      S.push(o);
    }
    for (i = 0; i < S.length; i++) if (!S[i].done && !S[i].opt) { S[i].next = true; break; }
    if (!S.some(function (x) { return x.next; })) for (i = 0; i < S.length; i++) if (!S[i].done) { S[i].next = true; break; }
    return S;
  }
  function progress(S) { var d = 0; for (var i = 0; i < S.length; i++) if (S[i].done) d++; return { d: d, n: S.length, pc: Math.round(d * 100 / S.length) }; }

  /* ---------------- styles ---------------- */
  var css = D.createElement("style");
  css.id = "dbt-css";
  css.textContent = [
    ".dbt-ui{--t-ink:#131715;--t-ink2:#3c443e;--t-muted:#68716a;--t-line:#d9ddd5;--t-paper:#f8f9f6;--t-sheet:#fff;--t-acc:#ff4a1c;--t-ok:#1f8a4c;--t-key:#eef0ea;font:14px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:var(--t-ink);letter-spacing:0;text-align:left}",
    ".dbt-ui *{box-sizing:border-box}",
    ".dbt-ui button{font:inherit;cursor:pointer}",
    ".dbt-i{width:18px;height:18px;flex:none;vertical-align:middle}",
    ".dbt-k{font-weight:700;color:var(--t-ink);background:var(--t-key);border:1px solid var(--t-line);border-radius:6px;padding:0 5px;white-space:nowrap}",
    "#dbt-root{position:fixed;right:calc(16px + env(safe-area-inset-right,0px));bottom:calc(78px + env(safe-area-inset-bottom,0px));z-index:2147481500;display:flex;flex-direction:column;align-items:flex-end;gap:10px;pointer-events:none}",
    "#dbt-root.l{right:auto;left:calc(16px + env(safe-area-inset-left,0px));align-items:flex-start}",
    "#dbt-root>*{pointer-events:auto}",
    ".dbt-pill{display:flex;align-items:center;gap:10px;border:0;padding:5px;border-radius:40px;background:var(--t-ink);color:#fff;box-shadow:0 10px 30px rgba(19,23,21,.28),0 2px 6px rgba(19,23,21,.2);transition:transform .15s}",
    ".dbt-pill:hover{transform:translateY(-2px)}.dbt-pill:focus-visible{outline:3px solid var(--t-acc);outline-offset:3px}",
    ".dbt-pill .tx{display:none;padding-right:12px;text-align:left}.dbt-pill.wide .tx{display:block}",
    ".dbt-pill .tx b{display:block;font-size:14px;line-height:1.2}.dbt-pill .tx small{display:block;font-size:12px;color:#cfd3cc;line-height:1.3;max-width:210px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".dbt-ring{position:relative;width:40px;height:40px;flex:none}.dbt-ring svg{width:40px;height:40px;transform:rotate(-90deg)}",
    ".dbt-ring circle{fill:none;stroke-width:4}.dbt-ring .bg{stroke:rgba(255,255,255,.18)}.dbt-ring .fg{stroke:var(--t-acc);stroke-linecap:round;transition:stroke-dashoffset .4s}",
    ".dbt-ring span{position:absolute;inset:0;display:grid;place-items:center;font-size:11px;font-weight:700}",
    ".dbt-help{width:36px;height:36px;border-radius:50%;border:0;background:var(--t-ink);color:#fff;opacity:.55;display:grid;place-items:center;box-shadow:0 4px 14px rgba(19,23,21,.25)}.dbt-help:hover,.dbt-help:focus-visible{opacity:1}",
    ".dbt-toast{display:flex;align-items:flex-start;gap:10px;max-width:320px;padding:11px 14px;border-radius:14px;background:var(--t-sheet);border:2px solid var(--t-ink);box-shadow:0 10px 30px rgba(19,23,21,.2);animation:dbtIn .3s ease-out}",
    ".dbt-ok{width:26px;height:26px;border-radius:50%;display:grid;place-items:center;background:var(--t-ok);color:#fff;flex:none}.dbt-ok .dbt-i{width:16px;height:16px}",
    ".dbt-panel{width:400px;max-width:calc(100vw - 24px);max-height:min(680px,calc(100vh - 120px));display:flex;flex-direction:column;background:var(--t-sheet);border:2px solid var(--t-ink);border-radius:18px;box-shadow:0 18px 50px rgba(19,23,21,.3);overflow:hidden;animation:dbtIn .2s ease-out}",
    "@keyframes dbtIn{from{opacity:0;transform:translateY(10px) scale(.98)}to{opacity:1;transform:none}}",
    ".dbt-top{background:var(--t-ink);color:#fff;padding:15px 14px 14px 18px}",
    ".dbt-top .r1{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}",
    ".dbt-top h2{margin:0;font-size:17px;line-height:1.25;color:#fff}.dbt-top p{margin:3px 0 0;font-size:13px;color:#cfd3cc}",
    ".dbt-x{border:0;background:none;color:#fff;width:34px;height:34px;border-radius:8px;display:grid;place-items:center;flex:none}.dbt-x:hover{background:rgba(255,255,255,.12)}",
    ".dbt-meter{display:flex;align-items:center;gap:12px;margin-top:13px}",
    ".dbt-bar{flex:1;height:8px;border-radius:8px;background:rgba(255,255,255,.18);overflow:hidden}.dbt-bar i{display:block;height:100%;background:var(--t-acc);border-radius:8px;transition:width .4s}",
    ".dbt-count{font-weight:700;font-size:13px;white-space:nowrap}",
    ".dbt-body{overflow-y:auto;padding:2px 14px 8px;overscroll-behavior:contain}",
    ".dbt-grp{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--t-muted);margin:14px 0 4px}",
    ".dbt-list{list-style:none;margin:0;padding:0}.dbt-step{border-bottom:1px solid var(--t-line)}.dbt-step:last-child{border-bottom:0}",
    ".dbt-row{all:unset;box-sizing:border-box;cursor:pointer;width:100%;display:grid;grid-template-columns:24px minmax(0,1fr) 18px;gap:10px;align-items:center;padding:10px 2px}",
    ".dbt-row:hover{background:var(--t-paper)}.dbt-row:focus-visible{outline:3px solid var(--t-acc)}",
    ".dbt-row .t{font-weight:600;font-size:14px;line-height:1.3}.dbt-row .t small{display:block;font-weight:400;font-size:12.5px;color:var(--t-muted);margin-top:1px}",
    ".dbt-row .t em{font-style:normal;font-weight:400;font-size:11px;color:var(--t-muted);border:1px solid var(--t-line);border-radius:10px;padding:0 6px;margin-left:6px}",
    ".dbt-row .dbt-i{color:var(--t-muted);transition:transform .15s}.dbt-step.open .dbt-row>.dbt-i{transform:rotate(90deg)}",
    ".dbt-dot{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;border:1.5px solid #b9bfb5;font-size:12px;font-weight:700;color:var(--t-muted);background:#fff}",
    ".dbt-step.done .dbt-dot{background:var(--t-ok);border-color:var(--t-ok);color:#fff}.dbt-step.done .dbt-dot .dbt-i{width:15px;height:15px;color:#fff}",
    ".dbt-step.done .dbt-row .t{color:var(--t-muted)}",
    ".dbt-step.next .dbt-dot{border:2px solid var(--t-ink);background:var(--t-acc);color:#fff}",
    ".dbt-bd{padding:0 2px 14px 34px}",
    ".dbt-bd ul{margin:0 0 12px;padding:0 0 0 18px;display:flex;flex-direction:column;gap:6px;font-size:13.5px;line-height:1.45;color:var(--t-ink2)}",
    ".dbt-acts{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}",
    ".dbt-btn{display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:0 12px;border-radius:9px;border:1.5px solid var(--t-ink);background:#fff;color:var(--t-ink);font-weight:600;font-size:13px}",
    ".dbt-btn:hover{background:var(--t-paper)}.dbt-btn.go{background:var(--t-ink);color:#fff}.dbt-btn.go:hover{background:#2a302c}.dbt-btn .dbt-i{width:15px;height:15px}",
    ".dbt-link{border:0;background:none;padding:0;color:var(--t-ink2);text-decoration:underline;text-underline-offset:2px;font-size:13px}",
    ".dbt-auto{font-size:12px;color:var(--t-muted)}",
    ".dbt-donenote{display:flex;gap:6px;align-items:center;font-size:13px;color:var(--t-ok);font-weight:600;margin-bottom:8px}",
    ".dbt-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 10px;padding:10px 16px;border-top:1.5px solid var(--t-line);background:var(--t-paper)}",
    ".dbt-all{padding:22px 18px;text-align:center;display:flex;flex-direction:column;gap:10px;align-items:center;color:var(--t-ink2)}",
    ".dbt-big{width:52px;height:52px;border-radius:50%;display:grid;place-items:center;background:var(--t-ok);color:#fff}.dbt-big .dbt-i{width:28px;height:28px}",
    /* welcome */
    ".dbt-modal{position:fixed;inset:0;z-index:2147482800;display:flex;align-items:center;justify-content:center;padding:12px;background:rgba(19,23,21,.5)}",
    ".dbt-card{width:min(560px,100%);max-height:calc(100vh - 24px);overflow:auto;background:var(--t-sheet);border:2px solid var(--t-ink);border-radius:18px;box-shadow:0 30px 80px rgba(0,0,0,.35);animation:dbtIn .2s ease-out}",
    ".dbt-in{padding:24px 24px 18px;display:flex;flex-direction:column;gap:14px}",
    ".dbt-in h2{margin:0;font-size:22px;line-height:1.2;color:var(--t-ink)}.dbt-in p{margin:0;color:var(--t-ink2)}",
    ".dbt-tag{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--t-acc)}",
    ".dbt-flow{display:flex;flex-wrap:wrap;gap:6px;align-items:center}",
    ".dbt-flow span{padding:6px 10px;border-radius:10px;border:1.5px solid var(--t-line);background:var(--t-paper);font-size:12.5px;color:var(--t-muted)}",
    ".dbt-flow span.me{border-color:var(--t-ink);background:var(--t-ink);color:#fff;font-weight:700}.dbt-flow .dbt-i{width:14px;height:14px;color:#a3aa9f}",
    ".dbt-pts{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:12px;font-size:14.5px}",
    ".dbt-pts li{display:grid;grid-template-columns:32px 1fr;gap:12px;align-items:start;color:var(--t-ink2)}.dbt-pts b{color:var(--t-ink)}",
    ".dbt-ico{width:32px;height:32px;border-radius:9px;display:grid;place-items:center;background:var(--t-key);border:1px solid var(--t-line)}.dbt-ico .dbt-i{width:17px;height:17px}",
    ".dbt-wfoot{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 24px;border-top:1.5px solid var(--t-line)}",
    ".dbt-dots{display:flex;gap:6px}.dbt-dots i{width:8px;height:8px;border-radius:50%;background:#cdd2c9}.dbt-dots i.on{background:var(--t-ink)}",
    /* spotlight */
    "#dbt-ring{position:fixed;z-index:2147482900;border-radius:10px;box-shadow:0 0 0 3px var(--t-acc),0 0 0 9999px rgba(19,23,21,.5);pointer-events:none;transition:all .2s}",
    "#dbt-ring.pulse{animation:dbtPulse 1.6s ease-out infinite}",
    "@keyframes dbtPulse{0%{box-shadow:0 0 0 3px var(--t-acc),0 0 0 3px rgba(255,74,28,.6),0 0 0 9999px rgba(19,23,21,.5)}70%{box-shadow:0 0 0 3px var(--t-acc),0 0 0 14px rgba(255,74,28,0),0 0 0 9999px rgba(19,23,21,.5)}100%{box-shadow:0 0 0 3px var(--t-acc),0 0 0 3px rgba(255,74,28,0),0 0 0 9999px rgba(19,23,21,.5)}}",
    "#dbt-bub{position:fixed;z-index:2147483000;width:340px;max-width:calc(100vw - 24px);background:var(--t-sheet);border:2px solid var(--t-ink);border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.35);padding:14px 16px 12px;animation:dbtIn .18s ease-out}",
    "#dbt-bub h3{margin:2px 0 6px;font-size:16px;line-height:1.25;color:var(--t-ink)}",
    "#dbt-bub ul{margin:0 0 10px;padding:0 0 0 18px;display:flex;flex-direction:column;gap:5px;font-size:13.5px;color:var(--t-ink2)}",
    "#dbt-bub .nav{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}",
    "#dbt-bub .miss{font-size:13px;color:var(--t-muted);margin:0 0 10px}",
    "@media (max-width:620px){#dbt-root{left:12px;right:12px;align-items:stretch}#dbt-root .dbt-pill,#dbt-root .dbt-help{align-self:flex-end}#dbt-root.l .dbt-pill,#dbt-root.l .dbt-help{align-self:flex-start}.dbt-panel{width:100%;max-width:none;max-height:calc(100vh - 150px)}.dbt-in{padding:20px 18px 14px}.dbt-wfoot{padding:12px 18px}}",
    "@media (prefers-reduced-motion:reduce){.dbt-ui *,#dbt-ring,#dbt-bub{animation:none!important;transition:none!important}}",
    "@media print{.dbt-ui,#dbt-ring{display:none!important}}"
  ].join("\n");

  /* ---------------- painting ---------------- */
  var root = null;
  function ring(p) {
    var r = 16, c = 2 * Math.PI * r, off = c * (1 - p.d / p.n);
    return '<span class="dbt-ring" aria-hidden="true"><svg viewBox="0 0 40 40"><circle class="bg" cx="20" cy="20" r="' + r + '"/><circle class="fg" cx="20" cy="20" r="' + r + '" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"/></svg><span>' + p.d + "/" + p.n + "</span></span>";
  }
  function stepHTML(x, n) {
    var open = W.open ? W.open === x.id : !!x.next;
    var cls = "dbt-step" + (x.done ? " done" : "") + (x.next ? " next" : "") + (open ? " open" : "");
    var acts = "";
    if (x.show) acts += '<button type="button" class="dbt-btn' + (x.done ? "" : " go") + '" data-t="show" data-id="' + x.id + '">' + svg("eye") + " Parodyti kur</button>";
    acts += x.done ? (x.auto && !x.hand ? "" : '<button type="button" class="dbt-link" data-t="undo" data-id="' + x.id + '">Dar neatlikta</button>')
      : '<button type="button" class="dbt-link" data-t="done" data-id="' + x.id + '">Pažymėti atlikta</button>';
    if (!x.done && x.check) acts += '<span class="dbt-auto">Pasižymės pats, kai atliksite.</span>';
    return '<li class="' + cls + '"><button type="button" class="dbt-row" data-t="toggle" data-id="' + x.id + '" aria-expanded="' + open + '">' +
      '<span class="dbt-dot">' + (x.done ? svg("tick") : n) + "</span>" +
      '<span class="t">' + esc(x.t) + (x.opt ? "<em>nebūtina</em>" : "") + "<small>" + esc(x.d) + "</small></span>" + svg("chev") + "</button>" +
      (open ? '<div class="dbt-bd">' + (x.done ? '<div class="dbt-donenote">' + svg("tick") + " Atlikta" + (x.auto ? "" : " (pažymėta ranka)") + "</div>" : "") +
        "<ul><li>" + x.b.map(rich).join("</li><li>") + "</li></ul>" + '<div class="dbt-acts">' + acts + "</div></div>" : "") + "</li>";
  }
  function panelHTML(S, p) {
    var all = p.d === p.n, html = "", g = "", next = null, i;
    for (i = 0; i < S.length; i++) if (S[i].next) next = S[i];
    if (!all) {
      for (i = 0; i < S.length; i++) {
        if (S[i].g !== g) { if (g) html += "</ul>"; g = S[i].g; html += '<div class="dbt-grp">' + esc(g) + '</div><ul class="dbt-list">'; }
        html += stepHTML(S[i], i + 1);
      }
      html += "</ul>";
    }
    return '<section class="dbt-panel" role="dialog" aria-label="Pradžios gidas: ' + esc(A.name) + '">' +
      '<div class="dbt-top"><div class="r1"><div><h2>' + (all ? "Viskas atlikta" : "Pradžia: " + esc(A.name)) + "</h2><p>" +
      (all ? "Visus žingsnius perėjote. Šaunu!" : p.d ? "Tęskite — kiekvienas žingsnis trunka kelias minutes." : "Žingsnis po žingsnio — nuo pirmo failo iki gamybos.") + "</p></div>" +
      '<button type="button" class="dbt-x" data-t="min" aria-label="Suskleisti" title="Suskleisti">' + svg("down") + "</button></div>" +
      '<div class="dbt-meter"><div class="dbt-bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + p.n + '" aria-valuenow="' + p.d + '"><i style="width:' + p.pc + '%"></i></div><span class="dbt-count">' + p.d + " iš " + p.n + "</span></div></div>" +
      (all ? '<div class="dbt-all"><span class="dbt-big">' + svg("tick") + "</span><p>Gidą bet kada atversite šiuo apvaliu mygtuku.</p>" +
        '<button type="button" class="dbt-btn" data-t="reset">Pradėti iš naujo</button></div>' : '<div class="dbt-body">' + html + "</div>") +
      '<div class="dbt-foot">' + (all ? "" : '<button type="button" class="dbt-btn go" data-t="guide">' + svg("play") + " Vesk mane" + (next && p.d ? " nuo " + (next.i + 1) + " žingsnio" : "") + "</button>") +
      '<span style="display:flex;gap:12px"><button type="button" class="dbt-link" data-t="welcome">Įžanga</button><button type="button" class="dbt-link" data-t="hide">Slėpti gidą</button></span></div></section>';
  }
  function paint() {
    if (!root) return;
    var s = st(), S = steps(), p = progress(S), next = null, i;
    for (i = 0; i < S.length; i++) if (S[i].next) next = S[i];
    var keepY = 0, b0 = root.querySelector(".dbt-body"); if (b0) keepY = b0.scrollTop;
    var html = "";
    if (W.toast) html += '<div class="dbt-toast" role="status"><span class="dbt-ok">' + svg("tick") + "</span><span><b>Atlikta:</b> " + esc(W.toast) + (next ? '<br><span style="font-size:13px;color:#68716a">Toliau: ' + esc(next.t) + "</span>" : "") + "</span></div>";
    if (s.hidden) {
      html += '<button type="button" class="dbt-help" data-t="unhide" aria-label="Atverti pradžios gidą" title="Pradžios gidas">' + svg("help") + "</button>";
    } else if (W.panel && W.guide < 0) {
      html += panelHTML(S, p);
    } else if (W.guide < 0) {
      var wide = !s.seenPill;
      html += '<button type="button" class="dbt-pill' + (wide ? " wide" : "") + '" data-t="open" aria-label="Pradžios gidas: atlikta ' + p.d + " iš " + p.n + '. Atverti." title="Pradžios gidas — ' + p.d + " iš " + p.n + '">' + ring(p) +
        '<span class="tx"><b>' + (p.d === p.n ? "Viskas atlikta" : "Pradžios gidas") + "</b><small>" + (next ? "Toliau: " + esc(next.t) : "Visi žingsniai atlikti") + "</small></span></button>";
    }
    root.innerHTML = html;
    var b1 = root.querySelector(".dbt-body"); if (b1 && keepY) b1.scrollTop = keepY;
  }
  function setPanel(v) {
    W.panel = !!v; try { sess().setItem(KEY + ".w", v ? "1" : "0"); } catch (e) {}
    if (v) save({ seenPill: 1 });
    paint();
    if (v) { var f = root.querySelector(".dbt-step.open .dbt-row, .dbt-x"); if (f) try { f.focus({ preventScroll: true }); } catch (e) {} }
  }

  /* ---------------- welcome (three screens) ---------------- */
  var wel = null;
  function welcomeHTML() {
    var flow = "", i;
    for (i = 0; i < FLOW.length; i++) flow += (i ? svg("chev") : "") + '<span class="' + (FLOW[i][0] === A.flow ? "me" : "") + '">' + esc(FLOW[i][1]) + "</span>";
    var pts = "";
    for (i = 0; i < A.points.length; i++) pts += '<li><span class="dbt-ico">' + svg(A.points[i][0]) + "</span><span><b>" + esc(A.points[i][1]) + ".</b> " + esc(A.points[i][2]) + "</span></li>";
    var S = steps();
    var pages = [
      '<span class="dbt-tag">Dėdės Baldai · ' + esc(A.name) + '</span><h2 id="dbt-wh">Sveiki! Tai — ' + esc(A.name) + "</h2><p>" + esc(A.intro) + "</p>" +
        "<p>Ši programa — viena iš grandinės, kuria keliauja vienas užsakymas:</p>" + '<div class="dbt-flow">' + flow + "</div>",
      '<h2 id="dbt-wh">Svarbiausia</h2><ul class="dbt-pts">' + pts + "</ul>",
      '<h2 id="dbt-wh">Jūsų pradžios gidas</h2><ul class="dbt-pts">' +
        '<li><span class="dbt-ico">' + svg("flag") + "</span><span><b>" + S.length + " trumpi žingsniai.</b> Kiekviename — ką spausti ir kodėl.</span></li>" +
        '<li><span class="dbt-ico">' + svg("eye") + "</span><span><b>„Parodyti kur“</b> paryškina tikrą mygtuką ekrane, <b>„Vesk mane“</b> veda per visus žingsnius iš eilės.</span></li>" +
        '<li><span class="dbt-ico">' + svg("tick") + "</span><span><b>Žingsniai pasižymi patys,</b> kai programa mato, kad padarėte (pvz. įkėlėte failą).</span></li></ul>" +
        '<p style="font-size:13px;color:#68716a">Gidą bet kada atversite apvaliu mygtuku apačioje ' + (A.side === "left" ? "kairėje" : "dešinėje") + ".</p>"
    ];
    var i0 = Math.min(W.wel, pages.length - 1), last = i0 === pages.length - 1, dots = "";
    for (i = 0; i < pages.length; i++) dots += '<i class="' + (i === i0 ? "on" : "") + '"></i>';
    return '<div class="dbt-card" role="dialog" aria-modal="true" aria-labelledby="dbt-wh" data-back-layer><div class="dbt-in">' + pages[i0] + "</div>" +
      '<div class="dbt-wfoot"><div class="dbt-dots" aria-label="Ekranas ' + (i0 + 1) + " iš " + pages.length + '">' + dots + "</div>" +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end">' +
      (i0 ? '<button type="button" class="dbt-btn" data-t="wback">Atgal</button>' : '<button type="button" class="dbt-link" data-t="wclose" aria-label="Uždaryti">Praleisti</button>') +
      (last ? '<button type="button" class="dbt-btn" data-t="wlist">Rodyti sąrašą</button><button type="button" class="dbt-btn go" data-t="wguide">' + svg("play") + " Vesk mane</button>"
        : '<button type="button" class="dbt-btn go" data-t="wnext">Toliau</button>') + "</div></div></div>";
  }
  function welcomeOpen() {
    spotClose(); W.wel = 0;
    if (!wel) { wel = D.createElement("div"); wel.className = "dbt-ui dbt-modal"; D.body.appendChild(wel); wel.addEventListener("click", onClick); wel.addEventListener("keydown", function (e) { if (e.key === "Escape") welcomeClose(false); }); }
    wel.innerHTML = welcomeHTML(); wel.style.display = "";
    var b = wel.querySelector(".dbt-btn.go"); if (b) try { b.focus(); } catch (e) {}
  }
  function welcomeClose(then) {
    if (wel && wel.parentNode) wel.parentNode.removeChild(wel);
    wel = null; save({ welcome: Date.now() });
    if (then === "list") setPanel(true); else if (then === "guide") guideStart(); else paint();
  }

  /* ---------------- spotlight and the guided walk ---------------- */
  var ringEl = null, bub = null, raf = 0;
  function spotClose() {
    if (ringEl && ringEl.parentNode) ringEl.parentNode.removeChild(ringEl);
    if (bub && bub.parentNode) bub.parentNode.removeChild(bub);
    ringEl = bub = null; W.spot = null; W.guide = -1; if (raf) clearInterval(raf); raf = 0;
  }
  function place() {
    if (!bub) return;
    var el = W.spot && W.spot.el, vw = window.innerWidth, vh = window.innerHeight;
    if (el && (!el.isConnected && !D.body.contains(el) || !vis(el))) { var again = find(W.spot.step.show); W.spot.el = el = again; }
    var bw = Math.min(340, vw - 24), bh = bub.offsetHeight || 180;
    if (!el) {
      if (ringEl) ringEl.style.display = "none";
      bub.style.left = Math.max(12, (vw - bw) / 2) + "px"; bub.style.top = Math.max(12, (vh - bh) / 2) + "px"; return;
    }
    var r = el.getBoundingClientRect(), pad = 6;
    if (ringEl) { ringEl.style.display = ""; ringEl.style.left = (r.left - pad) + "px"; ringEl.style.top = (r.top - pad) + "px"; ringEl.style.width = (r.width + 2 * pad) + "px"; ringEl.style.height = (r.height + 2 * pad) + "px"; }
    var top, left = r.left + r.width / 2 - bw / 2;
    if (r.bottom + 14 + bh < vh) top = r.bottom + 14;
    else if (r.top - 14 - bh > 0) top = r.top - 14 - bh;
    else if (r.right + 14 + bw < vw) { left = r.right + 14; top = r.top + r.height / 2 - bh / 2; }
    else if (r.left - 14 - bw > 0) { left = r.left - 14 - bw; top = r.top + r.height / 2 - bh / 2; }
    else top = vh - bh - 12;
    bub.style.left = Math.max(12, Math.min(vw - bw - 12, left)) + "px";
    bub.style.top = Math.max(12, Math.min(vh - bh - 12, top)) + "px";
  }
  function bubbleHTML(x, guided) {
    var S = steps(), y = S[x.i], el = W.spot && W.spot.el;
    var head = guided ? '<span class="dbt-tag">Žingsnis ' + (x.i + 1) + " iš " + S.length + (y.done ? " · atlikta ✓" : "") + "</span>" : '<span class="dbt-tag">' + esc(A.name) + "</span>";
    var miss = el ? "" : '<p class="miss">Šio mygtuko dabar ekrane nėra — jis atsiras, kai pereisite į reikiamą vietą. Sekite nurodymus.</p>';
    var navh = guided
      ? '<div class="nav"><button type="button" class="dbt-link" data-t="gstop">Baigti</button><span style="display:flex;gap:8px">' +
        (x.i ? '<button type="button" class="dbt-btn" data-t="gprev">Atgal</button>' : "") +
        '<button type="button" class="dbt-btn go" data-t="gnext">' + (x.i === S.length - 1 ? "Baigti gidą" : y.done ? "Toliau →" : "Toliau →") + "</button></span></div>"
      : '<div class="nav">' + (y.done ? "<span></span>" : '<button type="button" class="dbt-link" data-t="done" data-id="' + x.id + '">Pažymėti atlikta</button>') + '<button type="button" class="dbt-btn go" data-t="sclose">Supratau</button></div>';
    return head + "<h3>" + esc(x.t) + "</h3>" + miss + "<ul><li>" + x.b.map(rich).join("</li><li>") + "</li></ul>" + navh;
  }
  function spot(x, guided) {
    var keep = guided ? x.i : -1;
    spotClose(); W.guide = keep;
    var el = find(x.show);
    var go = function () {
      el = el || find(x.show);
      if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: "center", inline: "nearest" }); } catch (e) { el.scrollIntoView(); } }
      ringEl = D.createElement("div"); ringEl.id = "dbt-ring"; ringEl.className = "dbt-ui pulse";
      bub = D.createElement("div"); bub.id = "dbt-bub"; bub.className = "dbt-ui"; bub.setAttribute("role", "dialog"); bub.setAttribute("aria-label", x.t); bub.setAttribute("data-back-layer", "");
      W.spot = { step: x, el: el, guided: !!guided };
      bub.innerHTML = bubbleHTML(x, guided);
      D.body.appendChild(ringEl); D.body.appendChild(bub); bub.addEventListener("click", onClick);
      place(); setTimeout(place, 60);
      raf = setInterval(function () {
        if (!W.spot) return;
        var had = !!W.spot.el; place();
        if (had !== !!W.spot.el && bub) { bub.innerHTML = bubbleHTML(x, W.spot.guided); place(); }
      }, 250);
      var f = bub.querySelector(".dbt-btn.go"); if (f) try { f.focus({ preventScroll: true }); } catch (e) {}
    };
    paint();
    // go to the right screen first when the main place for this step is not shown yet
    var primary = typeof x.show === "string" ? x.show.split(" ;; ")[0] : x.show;
    if (x.open && !find(primary)) { el = null; try { x.open(); } catch (e) {} setTimeout(go, 450); } else go();
  }
  function guideStart(from) {
    var S = steps(), i = from == null ? -1 : from;
    if (i < 0) { for (var k = 0; k < S.length; k++) if (S[k].next) { i = k; break; } }
    if (i < 0) i = 0;
    W.panel = false; spot(S[i], true);
  }
  function guideGo(i) {
    var S = steps();
    if (i < 0) i = 0;
    if (i >= S.length) { spotClose(); setPanel(true); return; }
    spot(S[i], true);
  }

  /* ---------------- clicks ---------------- */
  function onClick(e) {
    var t = e.target.closest ? e.target.closest("[data-t]") : null;
    if (!t) return;
    var a = t.getAttribute("data-t"), id = t.getAttribute("data-id"), S = steps(), x = null, i;
    for (i = 0; i < S.length; i++) if (S[i].id === id) x = S[i];
    e.preventDefault(); e.stopPropagation();
    if (a === "open") return setPanel(true);
    if (a === "min") return setPanel(false);
    if (a === "toggle") { var isOpen = W.open ? W.open === id : !!(x && x.next); W.open = isOpen ? "__none" : id; return paint(); }
    if (a === "done") { save({ done: obj(id, true) }); W.open = ""; if (W.spot && !W.spot.guided) spotClose(); return paint(); }
    if (a === "undo") { var s0 = st(); s0.done = s0.done || {}; s0.done[id] = false; if (s0.auto) delete s0.auto[id]; try { store().setItem(KEY, JSON.stringify(s0)); } catch (er) {} W.open = id; return paint(); }
    if (a === "show" && x) { W.panel = false; return spot(x, false); }
    if (a === "sclose") { spotClose(); return paint(); }
    if (a === "guide") return guideStart();
    if (a === "gnext") return guideGo(W.guide + 1);
    if (a === "gprev") return guideGo(W.guide - 1);
    if (a === "gstop") { spotClose(); return setPanel(true); }
    if (a === "hide") { save({ hidden: true }); W.panel = false; return paint(); }
    if (a === "unhide") { save({ hidden: false }); return setPanel(true); }
    if (a === "reset") { try { store().removeItem(KEY); } catch (er) {} W.open = ""; return welcomeOpen(); }
    if (a === "welcome") { W.panel = false; paint(); return welcomeOpen(); }
    if (a === "wnext") { W.wel++; wel.innerHTML = welcomeHTML(); var g = wel.querySelector(".dbt-btn.go"); if (g) g.focus(); return; }
    if (a === "wback") { W.wel = Math.max(0, W.wel - 1); wel.innerHTML = welcomeHTML(); return; }
    if (a === "wclose") return welcomeClose(false);
    if (a === "wlist") return welcomeClose("list");
    if (a === "wguide") return welcomeClose("guide");
  }
  function obj(k, v) { var o = {}; o[k] = v; return o; }

  /* ---------------- self-ticking steps ---------------- */
  var toastT = 0;
  function tick() {
    var S = steps(), s = st(), fresh = null, auto = s.auto || {}, done = s.done || {}, ch = false;
    for (var i = 0; i < S.length; i++) {
      var x = S[i];
      if (!x.check || auto[x.id] || done[x.id] === false) continue;
      var ok = false; try { ok = !!x.check(); } catch (e) {}
      if (ok) { auto[x.id] = Date.now(); ch = true; if (!x.hand) fresh = fresh || x; }
    }
    if (!ch) return;
    save({ auto: auto });
    if (fresh) { W.toast = fresh.t; clearTimeout(toastT); toastT = setTimeout(function () { W.toast = ""; paint(); }, 6000); }
    if (W.spot && bub) { bub.innerHTML = bubbleHTML(W.spot.step, W.spot.guided); place(); }
    paint();
  }

  /* ---------------- start once the app is open (after the password gate and the sign-in) ---------------- */
  function blocked() {
    if (/\bhg-(wait|locked)\b/.test(HTML.className)) return true;
    if (D.getElementById("hub-gate")) return true;
    var w = D.querySelectorAll(".wa");
    for (var i = 0; i < w.length; i++) if (vis(w[i])) return true;
    return false;
  }
  function start() {
    W.started = true;
    D.head.appendChild(css);
    root = D.createElement("div"); root.id = "dbt-root"; root.className = "dbt-ui" + (A.side === "left" ? " l" : "");
    root.setAttribute("data-back-ignore", "");
    if (A.bottom) root.style.bottom = "calc(" + A.bottom + "px + env(safe-area-inset-bottom,0px))";
    D.body.appendChild(root);
    root.addEventListener("click", onClick);
    D.addEventListener("keydown", function (e) { if (e.key === "Escape" && W.spot) { spotClose(); paint(); } });
    // in the non-guided highlight, a click on the page (e.g. on the highlighted button) closes it and still goes through
    D.addEventListener("click", function (e) {
      if (!W.spot || W.spot.guided) return;
      if (bub && bub.contains(e.target)) return;
      setTimeout(function () { spotClose(); paint(); }, 0);
    }, true);
    try { W.panel = sess().getItem(KEY + ".w") === "1"; } catch (e) {}
    var q = "";
    try { q = (location.search.match(/[?&]gidas=([^&]*)/) || [])[1] || ""; } catch (e) {}
    if (q === "reset") { try { store().removeItem(KEY); } catch (e) {} }
    tick(); paint();
    if (q || !st().welcome) setTimeout(welcomeOpen, 500);
    setInterval(function () {
      var b = blocked() || !A.ready();
      if (root) root.style.display = b ? "none" : "";
      if (!b) tick();
    }, 1500);
  }
  function wait() {
    if (W.started) return;
    var ok = false; try { ok = D.body && !blocked() && A.ready(); } catch (e) {}
    if (ok) start(); else setTimeout(wait, 800);
  }

  window.DBTutorial = {
    app: ID,
    open: function () { if (!W.started) return; save({ hidden: false }); setPanel(true); },
    welcome: function () { if (W.started) welcomeOpen(); },
    guide: function () { if (W.started) guideStart(); },
    reset: function () { try { store().removeItem(KEY); } catch (e) {} if (W.started) welcomeOpen(); },
    apps: APPS
  };
  if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", function () { setTimeout(wait, 600); }); else setTimeout(wait, 600);
})();
