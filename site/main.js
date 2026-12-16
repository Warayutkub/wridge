// wridge.site — the bridge scrub, the Memory tabs, the npm terminal, gliding section links, the companion stickers, the mark's eyes, the download link.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  root.classList.add("js");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

  // ---- nav gets a hairline once the page moves
  const nav = $(".nav");
  const onScrollNav = () => nav.classList.toggle("scrolled", scrollY > 8);

  // ---- links to a section glide there (the browser's own smooth scroll races through 7000px in a blink)
  const ease = (t) => (1 - Math.cos(Math.PI * t)) / 2; // gentle in and out, no burst in the middle
  let glide = 0;
  const stopGlide = () => { cancelAnimationFrame(glide); glide = 0; };
  ["wheel", "touchstart", "keydown", "pointerdown"].forEach((ev) => addEventListener(ev, stopGlide, { passive: true }));
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const id = a.getAttribute("href").slice(1), target = id ? document.getElementById(id) : null;
    if (id && !target) return;
    e.preventDefault();
    const pad = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
    const goal = () => (id === "top" || !target ? 0 : Math.max(0, target.getBoundingClientRect().top + scrollY - pad));
    const from = scrollY, dist = Math.abs(goal() - from);
    const settle = () => {
      history.pushState(null, "", `#${id}`);
      if (target) { if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1"); target.focus({ preventScroll: true }); }
    };
    stopGlide();
    if (still.matches || dist < 2) { scrollTo({ top: goal(), behavior: "instant" }); return settle(); }
    const ms = Math.min(2000, 500 + Math.sqrt(dist) * 17), t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      scrollTo({ top: from + (goal() - from) * ease(t), behavior: "instant" });
      if (t < 1) glide = requestAnimationFrame(step); else { glide = 0; settle(); }
    };
    glide = requestAnimationFrame(step);
  });

  // ---- the mark's eyes look at the cursor (desktop pointers only)
  const eyes = $$(".nav .eye");
  if (matchMedia("(pointer: fine)").matches && !still.matches) {
    addEventListener("pointermove", (e) => {
      for (const eye of eyes) {
        const r = eye.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        const d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 160) * 0.9;
        eye.style.transform = `translate(${(dx / d) * k}px, ${(dy / d) * k}px)`;
      }
    }, { passive: true });
  }

  // ---- stickers pop in when their section arrives (once)
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
  }, { threshold: 0.4 });
  $$(".pop").forEach((el) => io.observe(el));

  // ---- Memory and Plan: each list switches its own screenshot
  $$(".maps").forEach((box) => {
    const stageImg = box.querySelector(".map-stage img"), maps = [...box.querySelectorAll(".map")];
    maps.forEach((btn) => btn.addEventListener("click", () => {
      if (btn.getAttribute("aria-selected") === "true") return;
      maps.forEach((b) => b.setAttribute("aria-selected", String(b === btn)));
      const src = `assets/img/${btn.dataset.shot}.webp`;
      const next = new Image(); next.src = src;
      stageImg.classList.add("swap");
      const show = () => { stageImg.src = src; stageImg.alt = btn.dataset.alt; requestAnimationFrame(() => stageImg.classList.remove("swap")); };
      (next.decode ? next.decode().catch(() => {}) : Promise.resolve()).then(() => setTimeout(show, still.matches ? 0 : 160));
    }));
    // arrow keys move along the list
    box.querySelector(".map-list").addEventListener("keydown", (e) => {
      if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
      const i = maps.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      const n = maps[(i + (e.key === "ArrowDown" ? 1 : maps.length - 1)) % maps.length];
      n.focus(); n.click();
    });
  });

  // ---- npm: three ways to add wridge; the terminal types the commands, then the output arrives
  const ways = $(".ways");
  if (ways) {
    const tabs = $$(".map", ways), term = $("#term", ways), bodies = $$(".term-body", term);
    const title = $(".term-title", term), copyBtn = $(".copy", term);
    let timers = [], current = bodies[0], seen = false;
    const later = (fn, ms) => timers.push(setTimeout(fn, ms));
    $$(".cmd span", term).forEach((s) => { s.dataset.full = s.textContent; });
    $$(".apps li.on", term).forEach((li) => li.classList.add("lit"));
    function play(body) {
      timers.forEach(clearTimeout); timers = [];
      body.classList.remove("show");
      const cmds = $$(".cmd", body), lit = $$(".apps .lit", body);
      [...body.children].filter((el) => !el.matches(".cmd")).forEach((el, i) => el.style.setProperty("--d", i * 110));
      $$(".apps li, .files li", body).forEach((li, i) => li.style.setProperty("--d", 120 + i * (li.closest(".apps") ? 40 : 90)));
      lit.forEach((li) => li.classList.remove("on"));
      const finish = (wait) => {
        later(() => body.classList.add("show"), wait);
        lit.forEach((li, i) => later(() => li.classList.add("on"), wait + 900 + i * 350));
      };
      if (still.matches) { cmds.forEach((c) => { c.querySelector("span").textContent = c.querySelector("span").dataset.full; }); lit.forEach((li) => li.classList.add("on")); return body.classList.add("show"); }
      cmds.forEach((c) => { c.querySelector("span").textContent = ""; c.classList.remove("typing"); });
      let t = 250;
      for (const c of cmds) {
        const span = c.querySelector("span"), full = span.dataset.full;
        later(() => c.classList.add("typing"), t);
        for (let i = 1; i <= full.length; i++) later(() => { span.textContent = full.slice(0, i); }, t + i * 26);
        t += full.length * 26 + 160;
        later(() => c.classList.remove("typing"), t);
        t += 240;
      }
      finish(t);
    }
    function pick(tab, focus) {
      tabs.forEach((b) => { const on = b === tab; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
      current = bodies.find((b) => b.dataset.way === tab.id);
      bodies.forEach((b) => { b.hidden = b !== current; });
      term.setAttribute("aria-labelledby", tab.id);
      title.textContent = current.dataset.title || "Terminal";
      if (focus) tab.focus();
      play(current);
    }
    tabs.forEach((tab) => tab.addEventListener("click", () => { if (tab.getAttribute("aria-selected") !== "true") pick(tab); }));
    $(".map-list", ways).addEventListener("keydown", (e) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      const i = tabs.indexOf(document.activeElement);
      if (!step || i < 0) return;
      e.preventDefault();
      pick(tabs[(i + step + tabs.length) % tabs.length], true);
    });
    // the first way plays when the terminal comes into view
    new IntersectionObserver((entries, obs) => {
      if (!entries.some((en) => en.isIntersecting) || seen) return;
      seen = true; obs.disconnect(); play(current);
    }, { threshold: 0.35 }).observe(term);
    copyBtn.addEventListener("click", async () => {
      const text = current.dataset.copy;
      try { await navigator.clipboard.writeText(text); }
      catch {
        const ta = Object.assign(document.createElement("textarea"), { value: text });
        document.body.append(ta); ta.select(); document.execCommand("copy"); ta.remove();
      }
      copyBtn.classList.add("done"); copyBtn.lastElementChild.textContent = "Copied";
      clearTimeout(copyBtn.t);
      copyBtn.t = setTimeout(() => { copyBtn.classList.remove("done"); copyBtn.lastElementChild.textContent = "Copy"; }, 1600);
    });
  }

  // ---- the bridge: scroll position drives the whole scene
  const run = $(".bridge-run"), track = $(".track"), frame = $(".frame"), size = $(".size");
  const cmds = $$(".cmds li"), steps = $$(".steps li"), caption = $(".caption");
  const NAMES = ["Overview", "Title", "Rows", "Back"];
  const COPY = ["You ask your AI for a screen, a fix, a flow.", "wridge carries each command across — one file at a time, in order.", "Figma builds it, and wridge remembers what you agreed."];
  let lastStep = -1;
  function paintBridge(p) {
    const work = clamp((p - 0.1) / 0.8); // 0 → 1 while the four commands cross
    const seg = Math.min(3, Math.floor(work * 4)), within = work * 4 - seg;
    cmds.forEach((li, i) => {
      li.classList.toggle("done", work >= 1 || i < seg);
      li.classList.toggle("flying", work > 0 && work < 1 && i === seg);
    });
    track.style.setProperty("--lit", work.toFixed(4));
    // the chip rides inside the track: its left edge goes from 12px to (track − chip − 12px)
    const chip = $(".in-flight", track), room = track.clientWidth - chip.offsetWidth - 24;
    chip.style.left = `${12 + Math.max(0, room) * within}px`;
    track.classList.toggle("idle", work <= 0 || work >= 1);
    track.classList.toggle("arrived", work >= 1);
    $(".in-flight b", track).textContent = cmds[seg].firstChild.nextSibling.textContent;
    // the screen builds top-down; the selection box hugs the newest band
    const reveal = work;
    const top = work >= 1 ? 0 : Math.max(0, reveal - 0.25), h = work >= 1 ? 1 : reveal - top;
    frame.style.setProperty("--reveal", reveal.toFixed(4));
    frame.style.setProperty("--sel-top", top.toFixed(4));
    frame.style.setProperty("--sel-h", h.toFixed(4));
    frame.style.setProperty("--sel-on", reveal > 0.02 ? 1 : 0);
    size.textContent = work >= 1 ? "Overview · 1280 × 820" : `${NAMES[seg]} · 1280 × ${Math.max(1, Math.round(h * 820))}`;
    // the three steps
    const step = p < 1 / 3 ? 0 : p < 2 / 3 ? 1 : 2;
    steps.forEach((li, i) => { li.classList.toggle("on", i <= step); li.querySelector(".bar").style.setProperty("--p", clamp(p * 3 - i).toFixed(3)); });
    if (step !== lastStep) { caption.textContent = COPY[step]; lastStep = step; }
  }
  // painted straight from the scroll event: a few style writes, no layout reads besides two rects
  function onScroll() {
    onScrollNav();
    if (!run || getComputedStyle(run).display === "none") return;
    if (still.matches) return paintBridge(1);
    const r = run.getBoundingClientRect();
    if (r.bottom < -200 || r.top > innerHeight + 200) return; // off screen
    paintBridge(clamp(-r.top / (r.height - innerHeight)));
  }
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  still.addEventListener?.("change", onScroll);
  onScroll();

  // ---- download buttons go straight to the newest installer (falls back to the Releases page)
  const KEY = "wridge-latest";
  const apply = (r) => {
    $$("[data-download]").forEach((a) => { a.href = r.url; });
    $$("[data-version]").forEach((s) => { s.textContent = r.version; });
    $$("[data-size]").forEach((s) => { s.textContent = r.size; });
  };
  try { const c = JSON.parse(sessionStorage.getItem(KEY)); if (c) apply(c); } catch { /* storage blocked */ }
  fetch("https://api.github.com/repos/Warayutkub/wridge/releases/latest", { headers: { Accept: "application/vnd.github+json" } })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((rel) => {
      const exe = rel.assets?.find((a) => /setup\.exe$/i.test(a.name));
      if (!exe) return;
      const r = { url: exe.browser_download_url, version: rel.tag_name.replace(/^v/, ""), size: `${Math.round(exe.size / 1048576)} MB` };
      apply(r);
      try { sessionStorage.setItem(KEY, JSON.stringify(r)); } catch { /* storage blocked */ }
    })
    .catch(() => { /* keep the Releases page link */ });
})();
