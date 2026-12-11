class CardsManifest {
  static async load(path) {
    try {
      const res = await fetch(path, { cache: "no-cache" });
      if (!res.ok) throw new Error(res.status);
      return await res.json();
    } catch (err) {
      console.warn(`No se pudo leer ${path}. ¿Ejecutaste "node scripts/cards.js"?`, err);
      return [];
    }
  }

  static generate(folder = "tarjetas") {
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
        return {
          src,
          alt: prev.alt ?? "",
          title: prev.title ?? "",
          technique: prev.technique ?? "",
          crop: prev.crop ?? "",
        };
      });

    fs.writeFileSync(output, JSON.stringify(items, null, 2));
    console.log(`${folder}.json actualizado: ${items.length} imagen(es).`);
  }
}

class CardsBento {
  static TILTS = [-2.2, 1.4, -0.8, 2.4, -1.6, 0.9, -2.6, 1.8];
  static CROP_PATTERN = /^\d+(\.\d+)?%(\s+\d+(\.\d+)?%){0,3}$/;
  static MODAL_UPSCALE = 1.5; // máximo que se agranda el original en el visor

  constructor(options = {}) {
    this.manifestPath = options.manifestPath || "assets/tarjetas/tarjetas.json";
    this.gridId = options.gridId || "cards";
    this.viewerId = options.viewerId || "card-viewer";
    this.items = [];
    this.meta = [];
  }

  async init() {
    this.grid = document.getElementById(this.gridId);
    if (!this.grid) return;

    this.items = await CardsManifest.load(this.manifestPath);
    if (!this.items.length) return;

    this.ensureViewer();
    this.renderGrid();
    this.bindEvents();
  }

  parseCrop(value) {
    const raw = String(value || "").trim();
    if (!CardsBento.CROP_PATTERN.test(raw)) return null;

    const n = raw.split(/\s+/).map((v) => parseFloat(v) / 100);
    const [t, r = t, b = t, l = r] = n;
    if (t + b >= 0.9 || l + r >= 0.9) return null;

    const pct = [t, r, b, l].map((v) => `${+(v * 100).toFixed(3)}%`).join(" ");
    return { css: `inset(${pct})`, t, r, b, l };
  }

  ensureViewer() {
    this.viewer = document.getElementById(this.viewerId);
    if (!this.viewer) {
      this.viewer = document.createElement("dialog");
      this.viewer.id = this.viewerId;
      this.viewer.className = "card-viewer";
      this.viewer.innerHTML = `
        <figure class="card-viewer-frame">
          <img alt="">
          <figcaption class="card-viewer-meta">
            <strong class="card-viewer-title"></strong>
            <span class="card-viewer-tech"></span>
          </figcaption>
        </figure>`;
      document.body.append(this.viewer);
    }
    this.viewerImg = this.viewer.querySelector("img");
    this.viewerTitle = this.viewer.querySelector(".card-viewer-title");
    this.viewerTech = this.viewer.querySelector(".card-viewer-tech");
  }

  renderGrid() {
    const frag = document.createDocumentFragment();
    const tilts = CardsBento.TILTS;

    this.items.forEach((item, index) => {
      const title = item.title || "";
      const crop = this.parseCrop(item.crop);

      const card = document.createElement("button");
      card.type = "button";
      card.className = "card-item";
      card.dataset.index = index;
      card.style.setProperty("--tilt", `${tilts[index % tilts.length]}deg`);
      card.setAttribute("aria-label", title ? `Ver tarjeta: ${title}` : `Ver tarjeta ${index + 1}`);

      card.innerHTML = `
        <span class="card-media"><img loading="lazy" draggable="false"></span>
        ${title ? `<span class="card-tag" aria-hidden="true"><span class="card-tag-title"></span></span>` : ""}`;

      if (title) card.querySelector(".card-tag-title").textContent = title;

      const img = card.querySelector("img");
      img.alt = item.alt || title || `Tarjeta ${index + 1}`;
      if (crop) img.style.setProperty("object-view-box", crop.css);

      const markLoaded = () => {
        if (img.naturalWidth && img.naturalHeight) {
          const w = img.naturalWidth * (1 - (crop ? crop.l + crop.r : 0));
          const h = img.naturalHeight * (1 - (crop ? crop.t + crop.b : 0));
          this.meta[index] = { ar: w / h, w };
          card.style.setProperty("--ar", (w / h).toFixed(4));
        }
        card.classList.add("is-loaded");
      };
      img.addEventListener("load", markLoaded);
      img.addEventListener("error", () => card.classList.add("is-error"));
      img.src = item.src;
      if (img.complete && img.naturalWidth) markLoaded();

      frag.append(card);
    });

    this.grid.append(frag);
  }

  openModal(index) {
    const item = this.items[index];
    if (!item) return;

    const meta = this.meta[index];
    const crop = this.parseCrop(item.crop);

    this.viewerImg.style.removeProperty("object-view-box");
    if (crop) this.viewerImg.style.setProperty("object-view-box", crop.css);
    if (meta) {
      this.viewerImg.style.setProperty("--ar", meta.ar.toFixed(4));
      this.viewerImg.style.setProperty("--nat-w", `${Math.round(meta.w * CardsBento.MODAL_UPSCALE)}px`);
    } else {
      this.viewerImg.style.removeProperty("--ar");
      this.viewerImg.style.removeProperty("--nat-w");
    }

    this.viewerImg.src = item.src;
    this.viewerImg.alt = item.alt || item.title || "Tarjeta";
    this.viewerTitle.textContent = item.title || "";
    this.viewerTitle.hidden = !item.title;
    this.viewerTech.textContent = item.technique || "";
    this.viewerTech.hidden = !item.technique;

    this.viewer.showModal();
  }

  bindEvents() {
    this.grid.addEventListener("click", (e) => {
      const card = e.target.closest(".card-item");
      if (!card) return;
      this.openModal(Number(card.dataset.index));
    });

    this.viewer.addEventListener("click", (e) => {
      if (e.target === this.viewer || e.target === this.viewerImg) {
        this.viewer.close();
      }
    });

    this.viewer.addEventListener("close", () => {
      this.viewerImg.removeAttribute("src");
    });
  }
}

if (typeof window === "undefined" && typeof process !== "undefined") {
  CardsManifest.generate("tarjetas");
} else if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    new CardsBento().init();
  });
}
