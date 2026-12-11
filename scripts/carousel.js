class Manifest {
  static async load(path) {
    try {
      const res = await fetch(path, { cache: "no-cache" });
      if (!res.ok) throw new Error(res.status);
      return await res.json();
    } catch (err) {
      console.warn(`No se pudo leer ${path}. ¿Ejecutaste "node scripts/carousel.js"?`, err);
      return [];
    }
  }

  static generate(folder) {
    const fs = require("fs");
    const path = require("path");

    const dir = path.join(__dirname, "..", "assets", folder);
    const output = path.join(dir, `${folder}.json`);
    const imageExt = /\.(webp|png|jpe?g)$/i;

    if (!fs.existsSync(dir)) {
      console.warn(`No existe assets/${folder}, se omite.`);
      return;
    }

    let existingMap = new Map();
    if (fs.existsSync(output)) {
      try {
        const currentData = JSON.parse(fs.readFileSync(output, "utf8"));
        currentData.forEach((item) => existingMap.set(item.src, item));
      } catch (e) {
        console.warn(`No se pudo leer ${output}.`);
      }
    }

    const items = fs
      .readdirSync(dir)
      .filter((file) => imageExt.test(file))
      .sort((a, b) => a.localeCompare(b, "es", { numeric: true }))
      .map((file) => {
        const src = `assets/${folder}/${file}`;
        const prev = existingMap.get(src) || {};
        const baseItem = {
          src,
          alt: prev.alt ?? file.replace(imageExt, "").replace(/[-_]+/g, " ").trim(),
        };

        // Default
        if (folder === "invitaciones") {
          return {
            ...baseItem,
            color: prev.color ?? "clr-pine-green",
            orientation: prev.orientation ?? "horizontal",
            ratio: prev.ratio ?? "",
            title: prev.title ?? "",
            caption: prev.caption ?? "",
            captionGap: prev.captionGap ?? "3rem",
          };
        }
        return baseItem;
      });

    fs.writeFileSync(output, JSON.stringify(items, null, 2));
    console.log(`${folder}.json actualizado: ${items.length} imagen(es).`);
  }
}

class DocsCarousel {
  constructor(options = {}) {
    this.manifestPath = options.manifestPath || "assets/docs/docs.json";
    this.trackId = options.trackId || "docs";
    this.viewerId = options.viewerId || "doc-viewer";

    this.speed = options.speed || 40;
    this.direction = options.direction || 1;
    this.resumeDelay = options.resumeDelay || 300;
    this.copies = options.copies || 3;

    this.docs = [];
    this.setWidth = 0;
    this.pos = 0;
    this.lastTime = 0;
    this.resumeAt = 0;
    this.hovering = false;
    this.dragging = false;
    this.visible = true;
    this.moved = false;
    this.startX = 0;
    this.startScroll = 0;
  }

  async init() {
    this.track = document.getElementById(this.trackId);
    this.viewer = document.getElementById(this.viewerId);
    if (!this.track || !this.viewer) return;

    this.docs = await Manifest.load(this.manifestPath);
    if (!this.docs.length) return;

    this.viewerImg = this.viewer.querySelector("img");
    this.reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

    this.renderCards();
    this.bindEvents();
    this.measure();

    this.lastTime = performance.now();
    requestAnimationFrame((t) => this.tick(t));
  }

  renderCards() {
    const frag = document.createDocumentFragment();

    for (let c = 0; c < this.copies; c++) {
      this.docs.forEach((doc, i) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "doc-card";
        card.dataset.index = i;
        card.setAttribute("aria-label", `Ver ${doc.alt}`);

        if (c !== 1) {
          card.tabIndex = -1;
          card.setAttribute("aria-hidden", "true");
        }

        const img = document.createElement("img");
        img.alt = doc.alt;
        img.loading = "lazy";
        img.draggable = false;

        const markLoaded = () => card.classList.add("is-loaded");
        img.addEventListener("load", markLoaded);
        img.addEventListener("error", () => card.classList.add("is-error"));
        img.src = doc.src;
        if (img.complete && img.naturalWidth) markLoaded();

        card.append(img);
        frag.append(card);
      });
    }

    this.track.append(frag);
  }

  normalize(v) {
    while (v < this.setWidth) v += this.setWidth;
    while (v >= this.setWidth * 2) v -= this.setWidth;
    return v;
  }

  measure() {
    const prev = this.setWidth;
    const first = this.track.children[0];
    const secondSet = this.track.children[this.docs.length];
    if (!first || !secondSet) return;

    this.setWidth = secondSet.offsetLeft - first.offsetLeft;
    this.pos = prev ? this.setWidth + (this.pos - prev) * (this.setWidth / prev) : this.setWidth;
    this.pos = this.normalize(this.pos);
    this.track.scrollLeft = this.pos;
  }

  pauseFor(ms) {
    this.resumeAt = performance.now() + ms;
  }

  tick(t) {
    const dt = Math.min((t - this.lastTime) / 1000, 0.05);
    this.lastTime = t;

    const canMove =
      !this.reduceMotion &&
      this.visible &&
      !this.hovering &&
      !this.dragging &&
      !this.viewer.open &&
      t >= this.resumeAt;

    if (canMove && this.setWidth) {
      this.pos = this.normalize(this.pos - this.direction * this.speed * dt);
      this.track.scrollLeft = this.pos;
    }

    requestAnimationFrame((nextT) => this.tick(nextT));
  }

  bindEvents() {
    this.track.addEventListener(
      "scroll",
      () => {
        if (Math.abs(this.track.scrollLeft - this.pos) > 2) {
          this.pos = this.normalize(this.track.scrollLeft);
          if (Math.abs(this.track.scrollLeft - this.pos) > 0.5) {
            this.track.scrollLeft = this.pos;
          }
          this.pauseFor(this.resumeDelay);
        }
      },
      { passive: true }
    );

    this.track.addEventListener("wheel", () => this.pauseFor(this.resumeDelay), { passive: true });
    this.track.addEventListener("touchstart", () => (this.resumeAt = Infinity), { passive: true });
    this.track.addEventListener("touchend", () => this.pauseFor(this.resumeDelay), { passive: true });

    this.track.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "mouse") this.hovering = true;
    });
    this.track.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "mouse") {
        this.hovering = false;
        this.pauseFor(600);
      }
    });
    this.track.addEventListener("focusin", () => (this.hovering = true));
    this.track.addEventListener("focusout", () => (this.hovering = false));

    this.track.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      this.dragging = true;
      this.moved = false;
      this.startX = e.clientX;
      this.startScroll = this.track.scrollLeft;
    });

    this.track.addEventListener("pointermove", (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.startX;
      if (!this.moved && Math.abs(dx) > 5) {
        this.moved = true;
        this.track.setPointerCapture(e.pointerId);
        this.track.classList.add("is-dragging");
      }
      if (this.moved) this.track.scrollLeft = this.startScroll - dx;
    });

    const endDrag = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.track.classList.remove("is-dragging");
      this.pauseFor(this.resumeDelay);
    };
    this.track.addEventListener("pointerup", endDrag);
    this.track.addEventListener("pointercancel", endDrag);

    this.track.addEventListener("click", (e) => {
      if (this.moved) {
        this.moved = false;
        return;
      }
      const card = e.target.closest(".doc-card");
      if (!card) return;

      const doc = this.docs[card.dataset.index];
      this.viewerImg.src = doc.src;
      this.viewerImg.alt = doc.alt;
      this.viewer.showModal();
    });

    this.viewer.addEventListener("click", () => this.viewer.close());
    this.viewer.addEventListener("close", () => {
      this.viewerImg.removeAttribute("src");
      this.pauseFor(600);
    });

    new IntersectionObserver(([entry]) => (this.visible = entry.isIntersecting)).observe(this.track);
    window.addEventListener("resize", () => this.measure());
    window.addEventListener("load", () => this.measure());
  }
}

if (typeof window === "undefined" && typeof process !== "undefined") {
  Manifest.generate("docs");
  Manifest.generate("invitaciones");
} else if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    new DocsCarousel().init();
  });
}
