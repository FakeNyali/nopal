class InvitesCarousel {
  static ALLOWED_COLORS = new Set([
    "clr-golden-ochre",
    "clr-bone",
    "clr-pine-green",
    "clr-terracotta",
  ]);

  static ALLOWED_ORIENTATIONS = new Set(["horizontal", "vertical"]);

  static HEX_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

  constructor(options = {}) {
    this.manifestPath = options.manifestPath || "assets/invitaciones/invitaciones.json";
    this.trackId = options.trackId || "invites";
    this.defaultTitle = options.title ?? "";
    this.defaultCaption = options.caption ?? "";
    this.defaultColor = options.defaultColor || "clr-pine-green";
    this.defaultOrientation = options.defaultOrientation || "horizontal";
    this.settleDelay = options.settleDelay || 150;

    this.invites = [];
    this.cards = [];
    this.index = 0;
    this.scrollTimer = null;
  }

  async init() {
    this.track = document.getElementById(this.trackId);
    if (!this.track) return;

    this.invites = await Manifest.load(this.manifestPath);
    if (!this.invites.length) return;

    this.reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

    this.renderSlides();
    this.renderEdges();
    this.bindEvents();
  }

  parseHex(hex) {
    let raw = hex.slice(1);
    if (raw.length === 3 || raw.length === 4) {
      raw = raw.split("").map((c) => c + c).join("");
    }
    const r = parseInt(raw.slice(0, 2), 16);
    const g = parseInt(raw.slice(2, 4), 16);
    const b = parseInt(raw.slice(4, 6), 16);
    const a = raw.length === 8 ? parseInt(raw.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }

  resolveColorConfig(color) {
    const raw = String(color || "").trim();

    if (InvitesCarousel.HEX_PATTERN.test(raw)) {
      const { r, g, b, a } = this.parseHex(raw);
      // Luminancia relativa (si es muy transparente, se asume el fondo claro de la página)
      const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const isLight = a < 0.45 || luminance > 0.55;

      return {
        type: "custom",
        hex: raw,
        textToken: isLight ? "var(--clr-cover-text-dark)" : "var(--clr-cover-text-light)",
      };
    }

    const token = raw.replace(/^--/, "");
    return {
      type: InvitesCarousel.ALLOWED_COLORS.has(token) ? token : this.defaultColor,
    };
  }

  resolveOrientation(orientation) {
    const clean = String(orientation || "").toLowerCase().trim();
    return InvitesCarousel.ALLOWED_ORIENTATIONS.has(clean) ? clean : this.defaultOrientation;
  }

  resolveRatio(ratio) {
    const clean = String(ratio || "").trim();
    return /^\d+(\.\d+)?(\s*\/\s*\d+(\.\d+)?)?$/.test(clean) ? clean : "";
  }

  resolveGap(gap) {
    const clean = String(gap || "").trim();
    return /^\d+(\.\d+)?(px|rem|em|svh|vh|%)$/.test(clean) ? clean : "";
  }

  renderSlides() {
    const frag = document.createDocumentFragment();

    this.invites.forEach((item) => {
      const colorConfig = this.resolveColorConfig(item.color);
      const orientation = this.resolveOrientation(item.orientation);
      const ratio = this.resolveRatio(item.ratio);
      const captionGap = this.resolveGap(item.captionGap);
      const title = item.title !== undefined ? String(item.title) : this.defaultTitle;
      const caption = item.caption !== undefined ? String(item.caption) : this.defaultCaption;

      const slide = document.createElement("div");
      slide.className = "invite-slide";
      if (captionGap) slide.style.setProperty("--invite-caption-gap", captionGap);

      const card = document.createElement("div");
      card.className = "invite";
      card.tabIndex = 0;
      card.dataset.alt = item.alt;
      card.dataset.color = colorConfig.type;
      card.dataset.orientation = orientation;

      if (colorConfig.type === "custom") {
        card.style.setProperty("--invite-custom-cover", colorConfig.hex);
        card.style.setProperty("--invite-custom-text", colorConfig.textToken);
      }

      if (ratio) card.style.setProperty("--invite-ratio", ratio);

      card.setAttribute("role", "button");
      card.setAttribute("aria-expanded", "false");
      card.setAttribute("aria-label", `Abrir invitación: ${item.alt}`);

      card.innerHTML = `
        <span class="invite-shadow"></span>
        <span class="invite-panel"><img alt=""></span>
        <span class="invite-flap">
          <span class="invite-face invite-cover"><em class="invite-title"></em></span>
          <span class="invite-face invite-inside"><img alt=""></span>
        </span>`;

      const titleEl = card.querySelector(".invite-title");
      titleEl.textContent = title;
      if (!title.trim()) titleEl.hidden = true;

      let loaded = 0;
      card.querySelectorAll("img").forEach((img) => {
        img.draggable = false;
        img.addEventListener("load", () => {
          if (++loaded === 2) card.classList.add("is-loaded");
        });
        img.addEventListener("error", () => card.classList.add("is-error"));
        img.src = item.src;
      });

      slide.append(card);

      const captionEl = document.createElement("p");
      captionEl.className = "invite-caption";
      captionEl.textContent = caption;
      if (!caption.trim()) captionEl.hidden = true;
      slide.append(captionEl);

      frag.append(slide);
      this.cards.push(card);
    });

    this.track.append(frag);
  }

  renderEdges() {
    const wrap = document.createElement("div");
    wrap.className = "invites-wrap";
    this.track.before(wrap);
    wrap.append(this.track);

    if (this.invites.length < 2) return;

    [
      ["prev", "Invitación anterior", -1],
      ["next", "Invitación siguiente", 1],
    ].forEach(([name, label, step]) => {
      const edge = document.createElement("button");
      edge.type = "button";
      edge.className = `invites-edge is-${name}`;
      edge.tabIndex = -1;
      edge.setAttribute("aria-label", label);
      edge.addEventListener("click", () => this.go(this.currentIndex() + step));
      wrap.append(edge);
    });
  }

  currentIndex() {
    return Math.round(this.track.scrollLeft / this.track.clientWidth) || 0;
  }

  go(i) {
    const total = this.invites.length;
    this.index = (i + total) % total;
    this.track.scrollTo({
      left: this.index * this.track.clientWidth,
      behavior: this.reduceMotion ? "auto" : "smooth",
    });
  }

  setOpen(card, open) {
    card.classList.toggle("is-open", open);
    card.setAttribute("aria-expanded", String(open));
    card.setAttribute("aria-label", `${open ? "Cerrar" : "Abrir"} invitación: ${card.dataset.alt}`);
  }

  closeOthers(index) {
    this.cards.forEach((card, i) => {
      if (i !== index && card.classList.contains("is-open")) this.setOpen(card, false);
    });
  }

  bindEvents() {
    this.track.addEventListener("click", (e) => {
      const card = e.target.closest(".invite");
      if (card) this.setOpen(card, !card.classList.contains("is-open"));
    });

    this.track.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        this.go(this.currentIndex() + (e.key === "ArrowRight" ? 1 : -1));
        return;
      }

      const card = e.target.closest(".invite");
      if (card && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        this.setOpen(card, !card.classList.contains("is-open"));
      }
    });

    this.track.addEventListener(
      "scroll",
      () => {
        clearTimeout(this.scrollTimer);
        this.scrollTimer = setTimeout(() => {
          this.index = this.currentIndex();
          this.closeOthers(this.index);
        }, this.settleDelay);
      },
      { passive: true }
    );

    window.addEventListener("resize", () => {
      this.track.scrollLeft = this.index * this.track.clientWidth;
    });
  }
}

document.addEventListener("DOMContentLoaded", () => {
  new InvitesCarousel().init();
});
