// FBL graphics: shared helpers. Templates read their data from window.__DATA__
// (set by render.js) and call window.__READY__() when the DOM is built.

const FBL = (() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Team lookup: data.teams is a map keyed by abbreviation.
  const team = (data, abbr) => ({ abbr, name: abbr, primary: "#333", secondary: "#fff", ...(data.teams?.[abbr] || {}) });

  // Team badge. Priority: logoUrl > jersey (real kit art pulled from the FBL arena place file) >
  // a generated jersey in team colours. `jersey` is a key in assets/jerseys (e.g. "philadelphia_away")
  // or any URL / data URI.
  let uid = 0;
  const JERSEY = "M33 7 L40 7 Q50 16 60 7 L67 7 L93 19 L84.5 40 L82 39 L82 93 L18 93 L18 39 L15.5 40 L7 19 Z";
  function jerseySrc(j) { return /[\/:]/.test(j) ? j : `../assets/jerseys/${j}.png`; }
  function badge(t, size = 96) {
    if (t.logoUrl) return `<div class="badge" style="width:${size}px;height:${size}px"><img src="${esc(t.logoUrl)}"></div>`;
    if (t.jersey) return `<div class="badge jersey" style="width:${size}px;height:${size}px"><img src="${esc(jerseySrc(t.jersey))}"></div>`;
    const id = "g" + (++uid);
    const txt = t.secondary, fs = t.abbr.length > 3 ? 21 : 25;
    return `<svg class="badge jersey" width="${size}" height="${size}" viewBox="0 0 100 100">
      <defs>
        <linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="${shade(t.primary, 12)}"/>
          <stop offset="1" stop-color="${shade(t.primary, -30)}"/>
        </linearGradient>
        <clipPath id="${id}c"><path d="${JERSEY}"/></clipPath>
      </defs>
      <g transform="translate(0 6) scale(1 .88)">
        <path d="${JERSEY}" fill="url(#${id})"/>
        <g clip-path="url(#${id}c)" fill="${t.secondary}">
          <path d="M7 19 L33 7 L36 7 L12 22 Z M93 19 L67 7 L64 7 L88 22 Z" opacity=".9"/>
          <path d="M3 30 L20 37 L20 41 L3 34 Z M97 30 L80 37 L80 41 L97 34 Z"/>
          <rect x="18" y="84" width="64" height="4" opacity=".85"/>
          <path d="M40 7 Q50 16 60 7 L60 10 Q50 20 40 10 Z"/>
        </g>
        <text x="50" y="${fs > 22 ? 58 : 56}" text-anchor="middle" font-family="Shoulders" font-weight="900" font-size="${fs}" fill="${txt}" letter-spacing="1">${esc(t.abbr)}</text>
      </g>
    </svg>`;
  }

  // Lighten (+) or darken (-) a hex colour by pct.
  function shade(hex, pct) {
    let h = hex.replace("#", ""); if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const n = parseInt(h, 16), f = pct / 100;
    const ch = (v) => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f);
    const r = ch(n >> 16), g = ch((n >> 8) & 255), b = ch(n & 255);
    return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }
  // Pick black or white text for a background colour.
  function ink(hex) {
    let h = hex.replace("#", ""); if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const n = parseInt(h, 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) > 160 ? "#07090d" : "#ffffff";
  }

  function lum(hex) {
    let h = hex.replace("#", ""); if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const n = parseInt(h, 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  }
  // Colour that reads on a dark background: team accent, else primary, else secondary if primary is near-black.
  const accent = (t) => t.accent || (lum(t.primary) < 50 ? t.secondary : t.primary);
  // Colour for big gradient washes: primary unless it is near-black, then the accent.
  const wash = (t) => (lum(t.primary) < 50 ? accent(t) : t.primary);

  // keeper line exists when the player faced shots in goal (pure GK, or a field player who rotated in)
  const keeps = (p) => p.pos === "GK" || (p.sv || 0) + (p.ga || 0) > 0;
  const pct = (m, a) => (a ? Math.round((m / a) * 100) : 0);
  const sv = (s, ga) => (s + ga ? (s / (s + ga)) : 0);

  // FBL PER and game rating (same weights as server/src/per.js; see docs/PER.md). Assists, takeaways and interceptions
  // count the same. PER is 0.85 x value per 20 minutes (average about 13), bent toward 30 above 20; the game rating gives partial credit for short shifts.
  function value(p) {
    const miss = Math.max(0, (p.sa || 0) - (p.sm || 0));
    return 2.7 * (p.pts || 0) + 1.6 * ((p.ast || 0) + (p.tka || 0) + (p.int || 0)) - 1.6 * (p.to || 0) - 0.8 * miss
      + 2.5 * (p.sv || 0) - 1.5 * (p.ga || 0);
  }
  const soften = (x) => (x <= 20 ? x : 20 + 10 * (1 - Math.exp(-(x - 20) / 10)));
  const per = (p) => soften((0.85 * value(p) * 20) / Math.max(p.min || 20, 8));
  const rating = (p) => value(p) * Math.sqrt(20 / Math.max(p.min || 20, 5));
  // Grades by where a game sits among all FBL games: A+ is the top 3%, A the next 7%, A- the next 10% (see docs/PER.md).
  const SCALE = [[37, "A+"], [29, "A"], [23, "A-"], [18, "B+"], [15, "B"], [11, "B-"], [8, "C+"], [4, "C"], [1, "C-"], [-4, "D"], [-1e9, "F"]];
  // On the bench (0:00 and nothing in the box): no grade, not a D.
  const benched = (p) => !(+p.min > 0) && !["pts", "ast", "tka", "int", "to", "sa", "sv", "ga"].some((k) => (p[k] || 0) > 0);
  const grade = (p) => (benched(p) ? "—" : SCALE.find(([t]) => rating(p) >= t)[1]);
  const gradeColor = (g) => g === "—" ? "#8a8f98" : g.startsWith("A") ? "var(--volt)" : g.startsWith("B") ? "#6fd3ff" : g.startsWith("C") ? "#ffb547" : "var(--loss)";

  // The FBL ball logo, redrawn as a vector so it stays sharp at any size.
  function logo(size = 64, { bg = false } = {}) {
    const id = "lg" + (++uid);
    return `<svg class="ball" width="${size}" height="${size}" viewBox="0 0 100 100">
      ${bg ? '<rect width="100" height="100" fill="#fbe33c"/>' : ""}
      <defs><clipPath id="${id}"><circle cx="50" cy="50" r="40"/></clipPath></defs>
      <circle cx="50" cy="50" r="40" fill="#fbe30c"/>
      <g clip-path="url(#${id})">
        <circle cx="44" cy="44" r="42" fill="none" stroke="#e8b54a" stroke-width="12" transform="translate(9 9)"/>
        <path d="M24 38 A29 29 0 0 1 46 21" fill="none" stroke="#fffbe0" stroke-width="5" stroke-linecap="round" opacity=".95"/>
        <path d="M21 47 A29 29 0 0 1 22 43" fill="none" stroke="#fffbe0" stroke-width="5" stroke-linecap="round" opacity=".95"/>
      </g>
      <circle cx="50" cy="50" r="40" fill="none" stroke="#07090d" stroke-width="7"/>
      <text x="51" y="60" text-anchor="middle" font-family="Inter" font-weight="900" font-size="29" letter-spacing="-.5" fill="#07090d" transform="skewX(-10) translate(10 0)">FBL</text>
    </svg>`;
  }

  // Flickball pitch: boundary, halfway line, centre circle, goal creases and goals.
  function pitch(w, h, { op = 0.085, pad = 40 } = {}) {
    const x0 = pad, y0 = pad, x1 = w - pad, y1 = h - pad, cy = h / 2, cx = w / 2, r = Math.min(h * 0.16, 150), cr = Math.min(h * 0.3, 260);
    return `<svg class="pitch" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" width="${w}" height="${h}">
      <g fill="none" stroke="#ffffff" stroke-opacity="${op}" stroke-width="5">
        <rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="40"/>
        <line x1="${cx}" y1="${y0}" x2="${cx}" y2="${y1}"/>
        <circle cx="${cx}" cy="${cy}" r="${r}"/>
        <path d="M${x0} ${cy - cr} A${cr} ${cr} 0 0 1 ${x0} ${cy + cr}"/>
        <path d="M${x1} ${cy - cr} A${cr} ${cr} 0 0 0 ${x1} ${cy + cr}"/>
        <path d="M${x0} ${cy - cr * 1.45} A${cr * 1.45} ${cr * 1.45} 0 0 1 ${x0} ${cy + cr * 1.45}" stroke-dasharray="14 14"/>
        <path d="M${x1} ${cy - cr * 1.45} A${cr * 1.45} ${cr * 1.45} 0 0 0 ${x1} ${cy + cr * 1.45}" stroke-dasharray="14 14"/>
        <rect x="${x0 - 22}" y="${cy - 50}" width="22" height="100"/><rect x="${x1}" y="${cy - 50}" width="22" height="100"/>
      </g>
      <circle cx="${cx}" cy="${cy}" r="7" fill="#fbe30c" fill-opacity="${op * 3}"/>
    </svg>`;
  }

  // Blocky placeholder figure (until the bot passes a real Roblox avatar render as avatarUrl)
  function cube(x, y, w, h, dp, c) {
    return `<polygon points="${x},${y} ${x + dp},${y - dp} ${x + w + dp},${y - dp} ${x + w},${y}" fill="${FBL.shade(c, 25)}"/>
      <polygon points="${x + w},${y} ${x + w + dp},${y - dp} ${x + w + dp},${y + h - dp} ${x + w},${y + h}" fill="${FBL.shade(c, -35)}"/>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;
  }
  function figure(t, num, gk) {
    const jc = FBL.wash(t), ink = FBL.lum(jc) > 170 ? "#07090d" : "#fff", skin = "#f2c79b", pants = "#1a1f2b";
    return `<svg width="380" height="540" viewBox="0 0 380 540">
      ${cube(52, 150, 64, 200, 18, jc)}
      <g transform="rotate(-28 300 160)">${cube(264, 40, 64, 200, 18, jc)}</g>
      ${cube(116, 340, 74, 190, 18, pants)}${cube(190, 340, 74, 190, 18, pants)}
      ${cube(116, 150, 148, 192, 22, jc)}
      <text x="190" y="${gk ? 300 : 305}" text-anchor="middle" font-family="Shoulders" font-weight="900" font-size="110" fill="${ink}">${esc(num ?? "")}</text>
      <text x="190" y="190" text-anchor="middle" font-family="Barlow" font-weight="800" font-size="20" letter-spacing="4" fill="${ink}" opacity=".85">${esc(t.abbr)}</text>
      ${cube(146, 40, 92, 92, 16, skin)}
      <rect x="168" y="70" width="12" height="16" rx="3" fill="#111"/><rect x="204" y="70" width="12" height="16" rx="3" fill="#111"/>
      <path d="M170 102 Q192 120 214 102" stroke="#111" stroke-width="5" fill="none" stroke-linecap="round"/>
      ${gk ? "" : `<g transform="translate(306 2)">${FBL.logo(70).replace('class="ball" ', '')}</g>`}
    </svg>`;
  }

  // The real flickball: a plain bright-yellow ball (Color3 255,255,0 on the arena's Flickball tool).
  // trail > 0 adds a motion streak behind it, pointing to angle `dir` (degrees, 0 = trail to the left).
  let bid = 0;
  function ball(size = 120, trail = 0, dir = 0) {
    // SVG is square and centred on the ball, so place it by its centre; the trail is rotated, the shading is not.
    const id = "fb" + (++bid), W = 100 + 2 * trail;
    return `<svg class="flickball" width="${size * W / 100}" height="${size * W / 100}" viewBox="${-trail} ${-trail} ${W} ${W}">
      <defs>
        <radialGradient id="${id}" cx=".36" cy=".3" r=".75">
          <stop offset="0" stop-color="#fffbe0"/><stop offset=".18" stop-color="#fff35a"/>
          <stop offset=".55" stop-color="#ffe600"/><stop offset=".85" stop-color="#e3b400"/><stop offset="1" stop-color="#a87400"/>
        </radialGradient>
        <linearGradient id="${id}t" x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stop-color="#fff200" stop-opacity=".75"/><stop offset="1" stop-color="#fff200" stop-opacity="0"/>
        </linearGradient>
      </defs>
      ${trail ? `<g transform="rotate(${dir} 50 50)"><path d="M50 4 L${-trail} 40 L${-trail} 60 L50 96 Z" fill="url(#${id}t)"/>
        <path d="M50 30 L${-trail * .7} 48 L${-trail * .7} 52 L50 70 Z" fill="#fff" opacity=".35"/></g>` : ""}
      <circle cx="50" cy="50" r="49" fill="url(#${id})"/>
      <ellipse cx="36" cy="28" rx="15" ry="9" fill="#fff" opacity=".55" transform="rotate(-30 36 28)"/>
    </svg>`;
  }
  // Shot % to one decimal, like the league bot ("33.3%", "100%").
  const shp = (p) => p.sa ? (Math.round(1000 * p.sm / p.sa) / 10).toString() + "%" : "—";

  // The player to watch (src/watch.js): "7.5 PTS  2.1 AST", and the season when the numbers are from an older one.
  const SHORT = { pts: "pts", ast: "ast", tka: "tka", int: "int", sv: "sv", svp: "sv%", ga: "ga" };
  const statline = (star, n = 4) => (star?.stats || []).slice(0, n).map((s) => `<b>${s.value}${s.key === "svp" ? "%" : ""}</b> ${s.key === "svp" ? "saved" : SHORT[s.key] || esc(s.label)}`).join("&ensp;");

  const ready = () => {
    const card = document.getElementById("card");
    if (card && !card.dataset.noPitch) {
      const r = card.getBoundingClientRect();
      card.insertAdjacentHTML("afterbegin", pitch(Math.round(r.width), Math.round(r.height)));
    }
    return Promise.all([document.fonts.ready, trimImages()]).then(() => { window.__RENDERED__ = true; });
  };

  // Crop the transparent padding around Roblox avatar renders (img[data-trim]).
  function trimImages() {
    return Promise.all([...document.querySelectorAll("img[data-trim]")].map((img) => new Promise((done) => {
      const go = () => {
        try {
          const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
          const x = c.getContext("2d"); x.drawImage(img, 0, 0);
          const d = x.getImageData(0, 0, c.width, c.height).data;
          let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
          for (let y = 0; y < c.height; y++) for (let i = 0; i < c.width; i++) if (d[(y * c.width + i) * 4 + 3] > 8) {
            if (i < x0) x0 = i; if (i > x1) x1 = i; if (y < y0) y0 = y; if (y > y1) y1 = y; }
          if (x1 <= x0) return done();
          const o = document.createElement("canvas"); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
          o.getContext("2d").drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
          img.removeAttribute("data-trim"); img.onload = () => done(); img.onerror = () => done(); img.src = o.toDataURL("image/png");
        } catch (e) { done(); } // cross-origin image: leave as is
      };
      img.complete && img.naturalWidth ? go() : (img.onload = go, img.onerror = () => done());
    })));
  }
  const _ready = () => document.fonts.ready.then(() => { window.__RENDERED__ = true; });

  // A rating star, drawn: the fonts here are Latin only and the server has no others, so a typed star comes out as an empty
  // box. part is how much of it is filled, 0 to 1. Its size comes from the template's CSS.
  const STAR = "M19 2l5.2 11.4 12.3 1.4-9.2 8.3 2.6 12.3L19 29.2 8.1 35.4l2.6-12.3-9.2-8.3 12.3-1.4z";
  const star = (part = 1, on = "currentColor", off = "#4a4a4a") => `<svg viewBox="0 0 38 38">${part < 1 ? `<path d="${STAR}" fill="${off}"/>` : ""}<path d="${STAR}" fill="${on}" style="clip-path:inset(0 ${100 - part * 100}% 0 0)"/></svg>`;
  const stars = (n, on, off) => [0, 1, 2, 3, 4].map((i) => star(Math.max(0, Math.min(1, n - i)), on, off)).join("");

  /** When a trophy was won, from trophies.js: every season if they fit, or else how recent the last one is. */
  const wonWhen = (t) => t.note || (t.seasons.length > 4 ? `Last in ${t.seasons.at(-1)}` : t.seasons.join(", "));

  return { wonWhen, statline, star, stars, keeps, ball, shp, esc, team, badge, logo, pitch, figure, shade, ink, lum, accent, wash, pct, sv, rating, per, value, grade, gradeColor, ready };
})();
