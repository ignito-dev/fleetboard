// PSPSPS — a woodcut in three plates.
const query = new URLSearchParams(location.search);
const still = query.has("at") ? Math.max(0, Number(query.get("at")) || 0) : null;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const ink = "#100d14",
  claret = "#511421",
  blood = "#a21d25",
  red = "#ed3823";
const flame = "#ff6331",
  sun = "#ffb632",
  bone = "#ffe6a0",
  white = "#fff6d1";
const { sin, cos, PI, abs, min, max, sqrt } = Math;
const tau = PI * 2;
const mix = (a, b, f) => a + (b - a) * f;
const clamp = (x) => min(1, max(0, x));
const ease = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));

const paper = document.createElement("canvas");
paper.id = "apparition";
paper.setAttribute("role", "img");
paper.setAttribute("aria-label", "Hold Space to call the cat");
const caption = document.createElement("section");
caption.id = "epitaph";
caption.innerHTML = '<div id="omen" role="status"></div><div id="voice"></div>';
const omen = caption.firstChild,
  voice = caption.lastChild;

let seed, c, W, H, top, scale, sky, beast, valley, grain, peace;
let fleet,
  speaking = "";
function random(a = 0, b = 1) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return mix(a, b, seed / 4294967296);
}
function fill(d, color) {
  c.fillStyle = color;
  c.fill(typeof d === "string" ? new Path2D(d) : d);
}
function line(d, color, width = 1) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke(typeof d === "string" ? new Path2D(d) : d);
}
function circle(x, y, r, color, width) {
  const p = new Path2D();
  p.arc(x, y, r, 0, tau);
  if (width) line(p, color, width);
  else fill(p, color);
}
function cut(x, y, dx, dy, w, color) {
  const n = (w / (Math.hypot(dx, dy) || 1)) * 0.5;
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(x - dy * n, y + dx * n);
  c.lineTo(x + dx, y + dy);
  c.lineTo(x + dy * n, y - dx * n);
  c.fill();
}
function star(x, y, r, color) {
  c.save();
  c.translate(x, y);
  c.scale(r, r);
  fill("M0 -1 Q.05 -.09 .66 0 Q.05 .09 0 1 Q-.05 .09 -.66 0 Q-.05 -.09 0 -1", color);
  c.restore();
}
function mirror(draw) {
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    draw(side);
    c.restore();
  }
}

// Coordinates are relative to the cat's centreline. Cache the fine cuts at display resolution.
function plate(x, y, w, h, paint, density = scale) {
  const old = c;
  const image = document.createElement("canvas");
  image.width = Math.ceil(w * density);
  image.height = Math.ceil(h * density);
  c = image.getContext("2d");
  c.scale(image.width / w, image.height / h);
  c.translate(-x, -y);
  paint();
  c = old;
  return () => c.drawImage(image, x, y, w, h);
}

function heavens() {
  const horizon = c.createLinearGradient(0, -top, 0, 820);
  horizon.addColorStop(0, "#b81922");
  horizon.addColorStop(0.53, red);
  horizon.addColorStop(1, flame);
  c.fillStyle = horizon;
  c.fillRect(-W / 2, -top, W, H);
  c.save();
  c.translate(0, 460);
  // Sunburst and eclipse
  for (let i = 0; i < 216; i++) {
    c.rotate(tau / 216);
    cut(0, 554, random(-8, 8), random(6, i % 3 ? 160 : 620), i % 3 ? 3 : 13, "#ff962952");
    if (!(i % 3)) cut(0, 558, 0, random(40, 120), 3, sun);
  }
  for (const [r, width] of [
    [552, 2],
    [539, 4],
    [534, 1],
    [513, 2],
  ])
    circle(0, 0, r, sun, width);
  for (let i = 0; i < 144; i++) {
    c.rotate(tau / 144);
    circle(0, 546, i % 6 ? 1.6 : 4, bone);
    if (!(i % 12)) star(0, 615, 32, bone);
  }
  circle(0, 0, 505, bone);
  circle(0, 0, 491, sun, 1.8);
  for (let i = 0; i < 2200; i++) {
    const a = random(0, tau),
      r = random(395, 504),
      x = r * cos(a),
      y = r * sin(a);
    cut(x, y, -random(4, 46), 0, random(0.5, 3), i % 3 ? sun : white);
  }
  c.restore();

  // Long tatters of cloud and black swifts crossing the sun.
  mirror((side) => {
    for (let i = 0; i < 14; i++) {
      const x = random(400, W * 0.65),
        y = random(-top, 640);
      const color = i % 4 === 0 ? flame : "#91132699";
      for (let j = 0; j < 21; j++) {
        const l = random(5, 90);
        cut(
          x + random(-75, 110),
          y + random(-l * 0.26, l * 0.26),
          -l * random(1, 4),
          l * 0.035,
          random(1, 12),
          color,
        );
      }
    }
    for (let i = 0; i < 110; i++) {
      const x = random(100, W / 2),
        y = random(-top, 700);
      if (Math.hypot(x, y - 460) > 516) star(x, y, random(2, 10), bone);
    }
    for (let i = 0; i < 18; i++) {
      c.save();
      c.translate(random(490, W * 0.5), 370 + side * 84 + random(-58, 58) + i * 4);
      c.rotate(random(-0.6, 0.6));
      const s = random(0.16, 0.78);
      c.scale(s, s);
      fill("M-19 -8 Q-6 -10 0 -1 Q7 -12 20 -9 Q7 -8 1 4 L0 6 L-2 3 Q-9 -7 -19 -8", ink);
      c.restore();
    }
  });
}

function head() {
  fill("M0 110 C280 110 560 285 572 580 Q770 624 930 886 H-930 Q-770 624 -572 580 C-560 285 -280 110 0 110", ink);
  mirror((side) => {
    // Torn ears and tufts
    const ear = "M143 150 Q280 58 489 7 Q520 82 450 322 L359 319Z";
    line(ear, claret, 11);
    fill(ear, ink);
    fill(
      "M236 157 Q287 108 458 44 Q461 142 426 235 Q413 176 378 131 L379 162 L346 124 L352 145 L310 124 L325 147Z",
      blood,
    );
    fill("M286 126 Q360 73 459 44 Q406 96 402 137 L380 111 L392 132 L367 111 L369 121 L351 108Z", red);
    for (let i = 0; i < 165; i++) {
      const f = random(),
        x = mix(468, 278, f),
        y = 46 + f * 87 + random(-8, 8);
      cut(x, y, random(-40, 6), random(-10, 66) * (1 - f), random(1, 6), i % 5 ? claret : flame);
      cut(462 - f * 20, 45 + f * 191, -random(1, 43), random(-45, 22), random(1, 5), ink);
    }
    for (let i = 0; i < 530; i++) {
      const a = random(-1.58, 0),
        x = 552 * cos(a),
        y = 523 + 400 * sin(a);
      const f = -sin(a);
      cut(
        x,
        y,
        random(15, 85) * (1 - f * 0.32),
        random(-65, 3) * (0.65 + f * 0.43),
        random(5, 19),
        i % 16 ? ink : claret,
      );
    }
    for (let i = 0; i < 2100; i++) {
      const x = random(5, 506),
        y = random(130, 600);
      if ((x / 552) ** 2 + ((y - 523) / 400) ** 2 > 1) continue;
      const angle = 0.57 * cos(y * 0.012 + x * 0.004) - 0.22;
      const l = random(6, 80);
      cut(x, y, l * cos(angle), l * sin(angle), random(0.6, 3), i % 12 === 0 ? claret : "#2a101b");
    }
    // Cheeks and whisker pads
    for (let i = 0; i < 180; i++) {
      const a = random(0.25, PI * 0.59),
        r = random(0.77, 1.08);
      const x = 219 + 172 * r * cos(a),
        y = 329 + 137 * r * sin(a);
      cut(x, y, random(7, 56), random(-16, 2), random(0.8, 3), i % 8 ? claret : blood);
    }
    for (let i = 0; i < 120; i++) {
      const f = random();
      cut(
        56 + f * 136,
        random(458, 502) - f * 10,
        random(8, 51),
        random(-17, 3),
        random(1, 4),
        i % 14 ? claret : red,
      );
    }
    for (let i = 0; i < 12; i++) {
      const x = random(71, 165);
      circle(x, random(484, 516) - x * 0.08, random(1.2, 3.8), i % 3 ? blood : flame);
    }
    // Eyebrow plumes
    for (let i = 0; i < 64; i++) {
      const f = random();
      cut(
        120 + f * 192,
        274 - 45 * sin(f * 2) - 24 * f + random(-16, 11),
        30 + random(0, 26),
        -random(10, 56),
        random(0.6, 3.4),
        i % 6 ? claret : blood,
      );
    }
    for (let i = 0; i < 8; i++) {
      const x = random(227, 373);
      line(
        `M${x} 237 Q${x + 30} 176 ${x + random(48, 94)} ${random(138, 170)}`,
        i % 3 ? claret : blood,
        random(0.8, 2),
      );
    }
  });
  // Nose
  fill("M-49 439 Q-42 425 0 430 Q42 425 49 439 L9 470 Q0 480 -9 470Z", blood);
  fill("M-48 437 Q-37 424 0 429 Q36 424 49 437 Q16 434 0 459 Q-9 438 -48 437", red);
  fill("M-42 434 Q-11 426 14 432 Q-7 431 -23 438Z", flame);
  mirror(() => fill("M49 437 Q20 431 17 451 Q42 438 29 461Z", ink));
}

function smile() {
  // The two parabolas share corners. Teeth grow along their own arch.
  const lip = (x) => 549 - 87 * (x / 340) ** 2;
  const jaw = (x) => 676 - 214 * (x / 340) ** 2;
  const mouth = "M-340 462 Q0 636 340 462 Q0 890 -340 462Z";
  line(mouth, claret, 20);
  line(mouth, red, 7);
  fill(mouth, "#090810");
  mirror(() => {
    fill("M0 540 Q82 558 351 451 Q314 497 279 524 Q310 492 313 476 Q93 568 0 549Z", red);
    line("M0 686 Q154 691 300 527 Q170 701 0 695", blood, 2);
    for (let i = 0; i < 200; i++) {
      const x = random(0, 340);
      cut(x, jaw(x) + 6, random(1, 40), random(2, 37), random(0.7, 4), i % 5 ? claret : blood);
    }
  });
  for (let row = 0; row < 2; row++) {
    const edge = row ? lip : jaw;
    for (let x = -338; x < 336; ) {
      const w = min(338 - x, random(9, 23)),
        m = x + w * 0.5;
      const fang = row && abs(abs(m) - 191) < w * 0.5;
      const l = (jaw(m) - lip(m)) * (fang ? 1.25 : random(0.24, 0.67)) * (row ? 1 : -0.85);
      const tip = m - m * 0.00082 * abs(l) + random(-5, 5),
        y = edge(m) + l;
      const d = `M${x} ${edge(x)} Q${m} ${edge(m) + (row ? -7 : 7)} ${x + w} ${edge(x + w)} Q${tip + w * 0.24} ${y - l * 0.22} ${tip} ${y} Q${tip + 1} ${y - l * 0.36} ${x} ${edge(x)}`;
      line(d, ink, 3);
      fill(d, row ? bone : "#efb352");
      cut(x + w * 0.22, edge(x + w * 0.22), tip - x - w * 0.22, l * 0.78, w * 0.29, row ? sun : blood);
      cut(x + w * 0.63, edge(m), tip - m - w * 0.13, l * 0.77, w * 0.12, white);
      x += w;
    }
  }
}

function iris(crimson) {
  const dark = crimson ? claret : blood;
  const mid = crimson ? red : sun;
  const light = crimson ? flame : bone;
  circle(0, 0, 102, ink);
  circle(0, 0, 96, dark);
  circle(0, 0, 89, mid);
  for (let i = 0; i < 610; i++) {
    c.rotate(random(0, tau));
    cut(0, random(87, 96), random(-4, 4), -random(5, 79), random(0.3, 3), i % 7 ? dark : ink);
    cut(0, random(28, 62), random(-6, 6), random(6, 36), random(0.5, 3), light);
    circle(random(-2, 2), random(43, 94), random(0.2, 1.5), i % 2 ? ink : light);
  }
  circle(0, 0, 92, ink, 1.6);
  circle(0, 0, 86, light, 0.9);
  for (let i = 0; i < 123; i++) {
    c.rotate(random(0, tau));
    cut(0, 20, 0, random(8, 49), random(2, 7), dark);
  }
}
let amber, scarlet, sclera;
function eyeball() {
  c.fillStyle = bone;
  c.fillRect(-181, -124, 362, 248);
  for (let i = 0; i < 230; i++) {
    const x = random(-181, 181),
      y = random(-120, 120);
    cut(x, y, random(-7, 7), random(-19, 17), random(1, 4), white);
  }
  mirror(() => {
    for (let i = 0; i < 130; i++) {
      const y = random(-123, 123);
      const x = 171 - abs(y) * 0.49;
      cut(x, y, random(-46, -5), -y * 0.37 + random(-10, 10), random(0.5, 4), i % 7 ? sun : red);
    }
    for (let i = 0; i < 18; i++) {
      let x = 165,
        y = random(-81, 81);
      const p = new Path2D();
      p.moveTo(x, y);
      for (let j = 0; j < 8; j++) p.lineTo((x -= random(4, 14)), (y += random(-6, 6)));
      line(p, blood, random(0.5, 2));
    }
  });
}

function eye(x, y, angle, size, open, gaze, down, crimson, dilate) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.scale(size, size);
  const lid = (height, low) =>
    `M-174 0 C-85 ${-height * 1.29} 72 ${-height * 1.4} 174 -5 C80 ${low * 1.29} -57 ${low * 1.42} -174 0Z`;
  const up = mix(-34, 104, open),
    low = mix(34, 94, open);
  const d = lid(up, low);
  line(lid(up + 22, low + 22), claret, 4);
  line(lid(up + 11, low + 11), crimson ? red : blood, 4);
  line(d, ink, 15);
  line(d, crimson ? red : flame, 4);
  if (open > 0.015) {
    c.save();
    c.clip(new Path2D(d));
    sclera();
    c.translate(gaze * 49, down * 37);
    (crimson ? scarlet : amber)();
    // Long spindle pupils dilate as the visitor approaches.
    c.save();
    c.scale(0.51 + 0.55 * dilate, 1);
    fill("M0 -94 C-92 -25 -68 48 0 95 C66 34 81 -36 0 -94Z", ink);
    c.restore();
    star(-22, -36, 24, white);
    circle(-38, -21, 5, white);
    circle(31, 38, 3.6, white);
    c.restore();
    fill(`M-174 0 C-85 ${-up * 1.29} 72 ${-up * 1.4} 174 -5 C73 ${-up * 1.06} -83 ${-up} -174 0`, "#600d204d");
  }
  c.restore();
}

function pine(x, y, h, color) {
  c.save();
  c.translate(x, y);
  c.rotate(random(-0.08, 0.08));
  c.scale(h, h);
  cut(0, 0.07, 0, -1.07, 0.045, color);
  for (let n = 0; n < 26; n++) {
    const f = random(0.03, 0.95),
      s = n % 2 ? 1 : -1,
      dx = s * (0.027 + f * 0.16) * random(0.45, 1.12);
    cut(0, f - 1, dx, f * 0.08 + 0.06, 0.018 + f * 0.079, color);
    if (h > 65) cut(dx * 0.53, f - 0.967, dx * 0.3, 0.134, 0.032, color);
  }
  c.restore();
}
function ridge(level, slope, rough, color, forest) {
  let jitter = 0;
  const p = new Path2D();
  p.moveTo(-W / 2, H);
  for (let x = -W / 2; x <= W / 2 + 4; x += 4) {
    jitter = 0.955 * jitter + random(-rough, rough);
    const y = level - slope * abs(x) + jitter + 12 * sin(x * 0.019 + level) + 6 * cos(x * 0.05);
    p.lineTo(x, y);
    if (forest && random() > 0.39) pine(x, y + 4, random(6, forest) * (0.26 + min(1, abs(x) * 0.0015)), color);
  }
  p.lineTo(W / 2, H);
  fill(p, color);
}
function paw() {
  c.save();
  c.translate(min(621, W * 0.445), 585);
  if (W < 1350) c.scale(0.84, 0.84);
  c.rotate(0.18);
  fill("M-218 125 Q-160 -150 132 -76 Q278 -21 312 162Z", ink);
  // Crescent claws curl over the ridgeline.
  for (let i = 3; i >= 0; i--) {
    c.save();
    c.translate(-155 + 103 * i, (i - 1.42) ** 2 * 31 - 54);
    c.rotate((i - 1.3) * 0.13);
    const toe = "M-70 112 C-93 -34 -38 -89 38 -47 Q75 -26 76 39 L56 108 Q-5 161 -70 112Z";
    line(toe, claret, 8);
    fill(toe, ink);
    for (let j = 0; j < 93; j++) {
      const a = random(-PI, 0),
        x = 64 * cos(a),
        y = 40 + 88 * sin(a);
      cut(x, y, x * 0.28 + random(-3, 3), random(-24, 16), random(1, 6), j % 8 ? claret : blood);
    }
    for (let j = 0; j < 110; j++) {
      const x = random(-63, 60),
        y = random(-28, 98);
      cut(x, y, x * 0.18 + random(-4, 4), random(-24, -2), random(0.6, 3.5), j % 7 ? "#2a101b" : claret);
    }
    const talon = "M26 29 Q40 41 22 64 Q-17 102 10 188 Q-85 88 -23 32 Q-6 12 26 29Z";
    line(talon, ink, 10);
    fill(talon, bone);
    fill("M26 29 Q40 41 22 64 Q-17 102 10 188 Q-36 89 26 29", sun);
    fill("M-37 97 Q-46 49 3 21 Q-37 54 -37 97", white);
    for (let j = 0; j < 18; j++) cut(random(-24, 28), random(25, 49), -12, random(2, 32), random(0.7, 2), blood);
    c.restore();
  }
  c.restore();
}

function landscape() {
  // The red chasm under the chin, between the near and far banks.
  const fog = c.createLinearGradient(0, 630, 0, 893);
  fog.addColorStop(0, "#f2282100");
  fog.addColorStop(0.4, red);
  fog.addColorStop(0.81, flame);
  fog.addColorStop(1, sun);
  c.fillStyle = fog;
  c.fillRect(-W / 2, 630, W, 340);
  ridge(806, 0.31, 4, blood, 37);
  ridge(828, 0.27, 3, claret, 68);
  mirror(paw);
  ridge(864, 0.23, 2, ink, 104);
  mirror(() => {
    for (let i = 0; i < 70; i++) {
      const x = random(112, W / 2);
      const h = (x / W + 0.16) * random(60, 315);
      pine(x, 904 - 0.19 * x, h, ink);
    }
    for (let i = 0; i < 350; i++) {
      const x = random(40, W / 2),
        y = random(838 - 0.155 * x, 901);
      cut(x, y, random(2, 42), random(-11, 4), random(0.5, 4), i % 5 ? claret : blood);
    }
  });
  spur();
}
function spur() {
  // A bare spur of rock beneath the visitor.
  fill(
    "M-325 922 L-161 868 L-92 861 L-124 851 L-50 840 L-65 834 L-16 829 L18 831 L42 836 L68 843 L49 846 L152 865 L224 913Z",
    ink,
  );
  for (let i = 0; i < 260; i++) {
    const x = random(-196, 196);
    cut(
      x,
      834 + abs(x) * 0.25 + random(0, 18),
      x * random(0.06, 0.42),
      random(1, 10),
      random(1, 4),
      i % 10 ? claret : red,
    );
    if (abs(x) > 23) cut(x, 842 + abs(x) * 0.23, random(-12, 14), random(-23, 0), random(1, 3), ink);
  }
  c.fillStyle = ink;
  c.fillRect(-W / 2, 910, W, H);
}

function visitor(t) {
  c.save();
  c.translate(0, 831);
  // The lamp and its pool of light
  const light = c.createRadialGradient(-37, -28, 4, -37, -28, 61 + 3 * sin(t * 3));
  light.addColorStop(0, "#ffffcc");
  light.addColorStop(0.24, "#ffba3288");
  light.addColorStop(1, "#ff862300");
  c.fillStyle = light;
  c.fillRect(-115, -111, 160, 160);
  fill("M-14 1 L-9 -46 L9 -45 L15 2 H6 L0 -27 L-6 1Z", ink);
  fill(
    "M-9 -78 L10 -76 Q12 -62 25 -44 L19 -41 L10 -51 L19 -19 Q7 -22 -18 -17 L-11 -55 L-23 -44 L-37 -48 L-35 -53 L-26 -52Z",
    ink,
  );
  fill("M-8 -79 L8 -77 L11 -55 L16 -26 L-14 -22 L-9 -60 L-24 -46 L-36 -49 L-35 -52 L-26 -51Z", bone);
  fill("M-6 -77 L7 -74 L9 -59 L4 -65 L9 -36 L4 -45 L6 -25 L-6 -24 L-2 -59 L-10 -55Z", sun);
  fill("M-10 -76 Q-14 -95 0 -95 Q14 -92 10 -75 L0 -72Z", ink);
  fill("M-10 -81 Q-9 -96 3 -94 L-3 -91Z", bone);
  const f = sin(3 * t) * 5;
  fill(
    `M-10 -78 Q14 -75 35 ${-82 + f} Q60 ${-94 - f} 89 ${-78 - f} L75 ${-78 - f} L88 ${-71 - f} Q60 ${-82 - f} 38 ${-70 + f} Q20 -65 -9 -70Z`,
    claret,
  );
  fill(
    `M-10 -78 Q14 -75 35 ${-82 + f} Q60 ${-94 - f} 89 ${-78 - f} Q60 ${-87 - f} 38 ${-74 + f} Q20 -68 -9 -74Z`,
    red,
  );
  line("M-42 -36 Q-36 -59 -32 -36 M-44 -36 H-30 M-44 -20 H-30", ink, 2.2);
  fill("M-43 -35 H-31 L-33 -21 H-41Z", white);
  star(-37, -28, 15, white);
  c.restore();
}

function readWall() {
  const alerts = [];
  const hub = (document.querySelector('#summary .badge[data-tone="error"]') || {}).textContent;
  const machines = document.querySelectorAll(".card");
  let online = 0;
  for (const machine of machines) {
    const name = machine.querySelector("h2").textContent;
    if (machine.hasAttribute("data-stale")) continue;
    online++;
    for (const thread of machine.querySelectorAll('.thread[data-tone="warning"], .thread[data-tone="error"]')) {
      const text = (selector) => thread.querySelector(selector).textContent;
      alerts.push({
        name,
        failed: thread.dataset.tone === "error",
        state: text(".state"),
        title: text(".title"),
        age: text(".age"),
      });
    }
  }
  const failed = alerts.filter((a) => a.failed).length;
  const waiting = alerts.length - failed;
  const working = Number((document.querySelector("#summary .fact b") || {}).textContent) || 0;
  fleet = { alerts, failed, waiting, working, hub, online, total: machines.length };
  const parts = [];
  if (failed) parts.push(["failed", failed + " failed"]);
  if (waiting) parts.push(["waiting", waiting + " need" + (waiting === 1 ? "s" : "") + " you"]);
  if (!alerts.length)
    parts.push(["", hub ? "Signal lost" : working ? working + " working" : online ? "All quiet" : "No signal"]);
  const label = parts.map((p) => p[1]).join(", ");
  if (omen.getAttribute("aria-label") !== label) {
    omen.setAttribute("aria-label", label);
    omen.replaceChildren();
    for (const [tone, words] of parts) {
      if (omen.childElementCount)
        omen.insertAdjacentHTML(
          "beforeend",
          '<svg viewBox="0 0 24 36" aria-hidden="true"><path d="M12 0Q13 17 24 18Q13 19 12 36Q11 19 0 18Q11 17 12 0"/></svg>',
        );
      const part = document.createElement("span");
      part.className = tone;
      part.textContent = words;
      omen.append(part);
    }
  }
  alerts.sort((a, b) => Number(b.failed) - Number(a.failed));
}

function tell(time, scene) {
  const { alerts, hub, online, total, working } = fleet;
  if (!hub && (alerts.length || working) && scene >= 38 && scene < 50) {
    const line = scene < 43 ? "“I tried to be very scary.”" : "“I thought you’d come home sooner.”";
    if (line !== speaking) voice.textContent = speaking = line;
    return;
  }
  const a = alerts[Math.floor(time / 8) % alerts.length];
  const words =
    hub ||
    (a
      ? `${a.name}  ·  ${a.state}${a.age ? "  ·  " + a.age : ""}`
      : !total
        ? "No machines yet"
        : `${online} of ${total} online`);
  const detail = hub
    ? "Last known state"
    : a
      ? a.title
      : !online
        ? "Is anybody there?"
        : working
          ? "It can hear them typing."
          : "You may sleep now.";
  if (speaking === words + detail) return;
  speaking = words + detail;
  const label = document.createElement("b");
  label.className = hub || (a && a.failed) ? "failed" : "";
  label.textContent = words;
  const story = document.createElement("span");
  story.textContent = detail;
  voice.replaceChildren(label, story);
}

function makePlates() {
  seed = 483;
  W = max(1140, (1080 * innerWidth) / innerHeight);
  H = (W * innerHeight) / innerWidth;
  top = 18 + (H - 1080) * 0.51;
  scale = min(1.6, (innerWidth * devicePixelRatio) / W, 2560 / W, 2600 / H);
  paper.width = Math.round(W * scale);
  paper.height = Math.round(H * scale);
  c = paper.getContext("2d", { alpha: false });
  c.scale(paper.width / W, paper.height / H);
  c.translate(W / 2, top);
  sky = plate(-W / 2, -top, W, H, heavens);
  beast = plate(-940, -12, 1880, 914, () => {
    head();
    smile();
  });
  valley = plate(-W / 2, 355, W, H - top - 355, landscape);
  amber = plate(-104, -104, 208, 208, () => iris(false), 2);
  scarlet = plate(-104, -104, 208, 208, () => iris(true), 2);
  sclera = plate(-181, -124, 362, 248, eyeball, 2);
  grain = plate(
    -W / 2,
    -top,
    W,
    H,
    () => {
      const w = c.canvas.width,
        h = c.canvas.height;
      const noise = c.createImageData(w, h);
      const pixels = new Uint32Array(noise.data.buffer);
      for (let i = 0; i < pixels.length; i++) {
        const n = random();
        pixels[i] = n < 0.5 ? ((n * 56) << 24) | 0x060218 : (((n - 0.5) * 36) << 24) | 0xa0e6ff;
      }
      c.putImageData(noise, 0, 0);
      for (let i = 0; i < (W * H) / 110; i++) {
        const x = random(-W / 2, W / 2),
          y = random(-top, H - top);
        const r = random() ** 6 * 2.3 + 0.2;
        cut(x, y, r * random(-3, 3), r * random(-1, 3), r, i % 3 ? "#06030b60" : "#ffe39c70");
      }
    },
    min(scale, 1),
  );
  peace = plate(-W / 2, -top, W, H, dusk);
}

function dusk() {
  seed = 124;
  const sky = c.createLinearGradient(0, -top, 0, 859);
  sky.addColorStop(0, "#0c101d");
  sky.addColorStop(0.44, "#164359");
  sky.addColorStop(0.7, "#54857f");
  sky.addColorStop(0.88, "#f9a451");
  sky.addColorStop(1, red);
  c.fillStyle = sky;
  c.fillRect(-W / 2, -top, W, H);
  for (let i = 0; i < 3200; i++) {
    const x = random(-W / 2, W / 2),
      y = random(-top, 715);
    circle(x, y, random(0.25, 1.45), i % 3 ? "#ffecaf60" : bone);
    if (!(i % 39)) star(x, y, random(3, 17), white);
  }
  for (let i = 0; i < 20; i++) {
    const x = random(-W / 2, W / 2),
      y = random(-top, 504);
    cut(x, y, -random(24, 128), random(3, 25), 1.9, bone);
    star(x, y, random(4, 12), white);
  }
  // A second, unbroken sun
  const glow = c.createRadialGradient(0, 677, 300, 0, 677, 677);
  glow.addColorStop(0, "#ffb632be");
  glow.addColorStop(1, "#ffb63200");
  c.fillStyle = glow;
  c.fillRect(-W / 2, 0, W, 1234);
  for (const r of [337, 346, 372, 512]) circle(0, 677, r, bone, 1.4);
  circle(0, 677, 324, bone);
  for (let i = 0; i < 1950; i++) {
    const a = random(0, tau),
      r = 323 * sqrt(random());
    cut(r * cos(a), 677 + r * sin(a), random(-61, 2), 0, random(0.2, 4), i % 3 ? "#fff6d170" : "#e8954560");
  }
  for (let i = 0; i < 28; i++) {
    const x = random(-W / 2, W / 2),
      y = random(488, 780);
    for (let j = 0; j < 36; j++)
      cut(x + random(-82, 140), y + random(-18, 20), random(-196, 105), 0, random(1, 10), "#ee833957");
  }
  ridge(860, 0.36, 6, "#de6231", 20);
  ridge(862, 0.31, 4, "#8f3529", 43);
  ridge(873, 0.255, 3, claret, 64);
  ridge(873, 0.215, 2, ink, 104);
  mirror(() => {
    for (let i = 0; i < 107; i++) {
      const x = random(176, W / 2);
      pine(x, 918 - 0.21 * x, random(35, 522) * ((x / W) * 2) ** 2, ink);
    }
  });
  spur();
  for (let i = 0; i < 1600; i++) {
    const x = random(-W / 2, W / 2),
      y = random(861 - abs(x) * 0.18, 904);
    const len = random(6, 39);
    cut(x, y, 11, -len, 2, claret);
    if (i % 5 === 0) star(x + 11, y - len, random(1, 6), i % 3 ? sun : red);
  }
}

function home(t) {
  peace();
  // One light lifts for each worker.
  for (let i = 0; i < min(100, fleet.working); i++) {
    const y = 702 - ((i * 239 + t * 14) % (720 + top));
    const x = sin(32 * i + 1) * (293 + abs(y - 600) * 0.49) + 26 * cos(i * 0.5 + t * 0.4);
    c.save();
    c.translate(x, y);
    c.rotate(0.1 * cos(t + i));
    const r = 0.7 + 0.4 * sin(2 * i);
    c.scale(r, r);
    const glow = c.createRadialGradient(0, 0, 6, 0, 0, 53);
    glow.addColorStop(0, "#ffb6329a");
    glow.addColorStop(1, "#ffb63200");
    c.fillStyle = glow;
    c.fillRect(-54, -54, 108, 108);
    fill("M-13 -15 Q0 -21 13 -15 L8 16 H-8Z", red);
    fill("M-10 -15 Q0 -9 10 -15 L6 15 H-6Z", sun);
    star(0, 8, 13, white);
    c.restore();
  }
  visitor(t);
  c.save();
  c.translate(41, 834);
  c.scale(1.32, 1.32);
  c.lineCap = "round";
  line(`M8 -6 Q36 2 40 -23 Q${44 + sin(t) * 8} -43 ${51 + sin(t) * 12} -33`, ink, 6);
  fill(
    "M-16 -1 Q-17 -6 -11 -5 L-14 -24 Q-26 -26 -23 -46 L-15 -40 L-9 -41 L-2 -50 L-2 -33 Q-3 -29 -6 -26 Q13 -30 16 -8 Q17 0 13 0Z",
    ink,
  );
  fill("M-18 -23 L-6 -27 L-4 -22 L-15 -19Z", red);
  circle(-14, -19, 2, sun);
  c.restore();
  // Two silhouettes, one shadow.
  cut(0, 833, 158, 63, 13, claret);
  cut(37, 835, 121, 61, 7, claret);
}

function watch(t, chorus, near, shut) {
  const { failed, waiting, working } = fleet;
  const z = 1 + near * 3.1;
  sky();
  c.save();
  c.translate(0, near * 204 - 6 * sin(t * 1.1));
  c.translate(0, 208);
  c.scale(z, z);
  c.translate(0, -208);
  beast();
  const gaze = sin(t * 0.56) * 0.24;
  const blink = ease((abs(((t + 2) % 12) - 6) - 0.03) * 4);
  const open = max(chorus, waiting || failed ? 1 : working ? 0.63 : 0) * blink;
  mirror((side) => {
    eye(214, 343, -0.19, 1, open, gaze * side - 0.12, 0.36, false, 0.3);
    for (let i = 0; i < 6; i++) {
      const y = 466 + i * 8;
      const dest = 342 + i * 54 + 6 * sin(t * 1.6 + i);
      const d = `M${106 + i * 4} ${y} Q${351 + i * 28} ${y - 48 + i * 4} ${635 + (i % 3) * 70} ${dest}`;
      line(d, ink, 4);
      line(d, i % 3 ? flame : bone, i % 3 ? 1.4 : 2);
    }
    if (chorus || failed > 1 || waiting > 2) {
      const eyes = [
        [166, 188, -0.26, 0.3],
        [285, 153, -0.42, 0.33],
        [382, 112, -0.68, 0.19],
        [383, 221, 0.33, 0.24],
        [455, 309, 0.74, 0.27],
        [442, 397, 0.09, 0.2],
        [54, 275, 0.52, 0.125],
        [126, 236, -0.3, 0.108],
        [237, 201, -0.47, 0.147],
        [67, 144, 0.33, 0.128],
        [355, 176, 0.3, 0.116],
        [465, 246, 0.39, 0.11],
      ];
      eyes.forEach(([x, y, angle, r], i) => {
        // After the first failure and two requests, each new alert grows another eye.
        const n = 2 * i + (side === 1 ? 1 : 0);
        const extraFailures = max(0, failed - 1);
        const live = n < extraFailures + max(0, waiting - 2);
        const f = live ? 1 : ease(chorus * 2 - i * 0.082);
        if (f) eye(x, y, angle, r, f, sin(i + t) * 0.4, 0.35, live ? n < extraFailures : failed && i % 3 === 0, 0.1);
      });
    }
  });
  if (failed) {
    fill("M-35 238 Q-15 317 -21 390 L-18 415 L-13 341 Q-4 297 1 359 L5 429 L11 351 L18 282 Q24 259 41 243Z", red);
    circle(-18, 403 + 19 * sin(t * 2), 4, red);
  }
  eye(0, 207, 0, 0.57, max(near, failed ? 1 : 0) * (1 - shut), gaze, 0.18, failed, near);
  c.restore();
  valley();
  visitor(t);
}

function paint(t, scene) {
  const chorus = ease((scene - 16) * 0.6) * (1 - ease((scene - 37) * 1.5));
  const near = scene >= 50 ? 0 : ease((scene - 30) / 4.5);
  const reveal = ease((scene - 36.5) / 1.75) * (1 - ease((scene - 50) / 3));
  if (reveal < 1) watch(t, chorus, near, scene >= 50 ? 0 : ease((scene - 36) * 2));
  if (reveal > 0) {
    c.globalAlpha = reveal;
    home(t);
    c.globalAlpha = 1;
  }
  for (let i = 0; i < 75; i++) {
    const x = sin(i * 31) * 410 + sin(i + t * 0.62) * 25,
      y = 880 - ((i * 121 + t * (12 + (i % 26))) % 260);
    c.globalAlpha = 0.5 + 0.48 * sin(t * 1.2 + i);
    star(x, y, (i % 4) + 1.4, i % 3 ? sun : bone);
  }
  c.globalAlpha = 1;
  grain();
}

// The purr is amplitude modulation at 24 Hz. Its fifth resolves to a very small mew.
let audio, volume;
function purr() {
  if (!window.AudioContext) return;
  if (!audio) audio = new AudioContext();
  audio.resume().catch(() => {});
  volume = audio.createGain();
  volume.connect(audio.destination);
  const now = audio.currentTime;
  volume.gain.setValueAtTime(0, now);
  volume.gain.linearRampToValueAtTime(0.11, now + 0.7);
  volume.gain.linearRampToValueAtTime(0.19, now + 5.4);
  volume.gain.linearRampToValueAtTime(0.09, now + 6.5);
  volume.gain.linearRampToValueAtTime(0, now + 11);
  const throat = audio.createGain();
  throat.gain.value = 0.5;
  throat.connect(volume);
  const pulse = audio.createOscillator();
  pulse.frequency.value = 24;
  const depth = audio.createGain();
  depth.gain.value = 0.4;
  pulse.connect(depth).connect(throat.gain);
  pulse.start();
  pulse.stop(now + 11);
  for (const hz of [55, 82.4, 110.6, 164.8]) {
    const bass = audio.createOscillator();
    bass.type = "triangle";
    bass.frequency.setValueAtTime(hz, now);
    bass.frequency.linearRampToValueAtTime(hz * 0.8, now + 6);
    bass.frequency.linearRampToValueAtTime(hz * 1.5, now + 8);
    bass.connect(throat);
    bass.start();
    bass.stop(now + 11);
  }
  const mew = audio.createOscillator(),
    breath = audio.createGain();
  mew.type = "triangle";
  mew.frequency.setValueAtTime(465, now + 8);
  mew.frequency.exponentialRampToValueAtTime(805, now + 8.15);
  mew.frequency.exponentialRampToValueAtTime(420, now + 8.68);
  breath.gain.setValueAtTime(0, now + 8);
  breath.gain.linearRampToValueAtTime(0.8, now + 8.13);
  breath.gain.linearRampToValueAtTime(0, now + 8.68);
  mew.connect(breath).connect(volume);
  mew.start(now + 8);
  mew.stop(now + 8.7);
}

let frame,
  last = -Infinity,
  called = null,
  released = null,
  origin = 0;
function draw(now) {
  const time = still != null ? still : now / 1000;
  // Once every three minutes the whole sky comes close. Holding calls it early.
  let scene = calm.matches && still === null ? 0 : (time - origin) % 180;
  if (scene >= 53) scene = 0;
  if (!fleet.working && !fleet.alerts.length && !fleet.hub) scene = 41;
  if (called !== null) {
    const elapsed = (released != null ? released : time) - called;
    const since = released === null ? 0 : time - released;
    const linger = elapsed >= 7 ? max(0, 9.25 - elapsed) : 0;
    if (released !== null && (calm.matches || since >= 3 + linger)) {
      called = released = null;
    } else if (calm.matches) {
      scene = 0;
    } else if (released !== null && elapsed >= 7) {
      scene = since < linger ? 29 + elapsed + since : 50 + since - linger;
    } else {
      const age = max(0, elapsed - since * max(1, elapsed / 2.8));
      scene = age < 1 ? 16 + age * 2 : min(48, 29 + age);
    }
  }
  if (now - last > 1000 / 32) {
    tell(time, scene);
    paint(calm.matches && still === null ? 0 : time, scene);
    last = now;
  }
  if (still === null && !calm.matches) frame = requestAnimationFrame(draw);
}
function refresh() {
  cancelAnimationFrame(frame);
  last = -Infinity;
  draw(performance.now());
}
function summon() {
  if (still !== null || called !== null || (!fleet.working && !fleet.alerts.length)) return;
  called = performance.now() / 1000;
  refresh();
  purr();
}
function letGo() {
  if (called === null || released !== null) return;
  released = origin = performance.now() / 1000;
  if (volume) {
    const level = volume.gain.value;
    volume.gain.cancelScheduledValues(audio.currentTime);
    volume.gain.setValueAtTime(level, audio.currentTime);
    volume.gain.setTargetAtTime(0, audio.currentTime, 0.12);
  }
  refresh();
}
function start() {
  document.body.append(paper, caption);
  document.body.classList.add("conjured");
  makePlates();
  readWall();
  if (document.querySelector("#summary .hero")) refresh();
  const observer = new MutationObserver(() => {
    readWall();
    refresh();
  });
  for (const id of ["summary", "machines"]) observer.observe(document.getElementById(id), { childList: true });
  let pendingResize;
  addEventListener("resize", () => {
    clearTimeout(pendingResize);
    pendingResize = setTimeout(() => {
      makePlates();
      refresh();
    }, 120);
  });
  calm.addEventListener("change", refresh);
  paper.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    paper.setPointerCapture(event.pointerId);
    summon();
  });
  paper.addEventListener("lostpointercapture", letGo);
  paper.addEventListener("contextmenu", (event) => event.preventDefault());
  addEventListener("blur", letGo);
  addEventListener("keydown", (event) => {
    if (event.code === "Space" && !event.repeat) summon();
  });
  addEventListener("keyup", (event) => {
    if (event.code === "Space") letGo();
  });
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
else start();
