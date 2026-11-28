// Animated canvas backdrop — Travis Scott dark aesthetic + drifting code blocks

const SNIPPETS = [
  `function ragePulse(x) {\n  return Math.sin(x) * 0xFF;\n}`,
  `const astro = new World();\nastro.ignite("SICKO MODE");`,
  `while (crowd.alive) {\n  bass.drop();\n  lights.cut();\n}`,
  `import { flame } from "@travis/core";\nflame.level = Infinity;`,
  `type Utopia = {\n  sky: "neon";\n  sound: "loud";\n};`,
  `const goosebumps = [\n  ...skin, ...crowd\n].flat();`,
  `class Rodeo extends Stage {\n  enter() { chaos(); }\n}`,
  `export default function Days(\n  before, after\n) {}`,
  `git commit -m "sicko mode"\ngit push origin rage`,
  `SELECT * FROM astroworld\nWHERE bpm > 140;`,
  `DROP TABLE doubts;\nINSERT INTO confidence;`,
  `for (let i = 0; i < Inf; i++)\n  bass[i].amplify(16);`,
  `if (haters.length > 0) {\n  haters.forEach(ignore);\n}`,
  `const sky = await fetch(\n  "/api/utopia"\n).then(r => r.sky);`,
  `@keyframes rage {\n  0%  { opacity:0 }\n  100%{ opacity:1 }\n}`,
];

const RED   = { r: 220, g: 30,  b: 30  };
const DIM   = { r: 140, g: 20,  b: 20  };
const AMBER = { r: 255, g: 90,  b: 10  };

function lerpColor(a, b, t) {
  return {
    r: Math.round(a.r + (b.r - a.r) * t),
    g: Math.round(a.g + (b.g - a.g) * t),
    b: Math.round(a.b + (b.b - a.b) * t),
  };
}

class Block {
  constructor(canvas) {
    this.canvas = canvas;
    this.reset(true);
  }

  reset(init = false) {
    const { width, height } = this.canvas;
    this.text = SNIPPETS[Math.floor(Math.random() * SNIPPETS.length)];
    this.lines = this.text.split("\n");
    this.fontSize = 11 + Math.random() * 7;
    this.lineH = this.fontSize * 1.55;
    this.w = this.fontSize * 0.62 * Math.max(...this.lines.map(l => l.length));
    this.h = this.lines.length * this.lineH + 20;
    this.x = Math.random() * (width + 400) - 200;
    this.y = init
      ? Math.random() * height
      : -this.h - Math.random() * 300;
    this.vy = 0.18 + Math.random() * 0.52;
    this.vx = (Math.random() - 0.5) * 0.18;
    this.alpha = 0.08 + Math.random() * 0.28;
    this.glow = Math.random() < 0.25; // some blocks glow brighter
    this.phase = Math.random() * Math.PI * 2;
    this.speed = 0.008 + Math.random() * 0.012;
    this.color = Math.random() < 0.6 ? RED : Math.random() < 0.5 ? DIM : AMBER;
  }

  update(dt) {
    this.phase += this.speed * dt;
    const wobble = Math.sin(this.phase) * 0.6;
    this.x += this.vx + wobble * 0.04;
    this.y += this.vy * (dt / 16);
    if (this.y > this.canvas.height + this.h + 60) this.reset();
  }

  draw(ctx) {
    const c = this.color;
    const pulse = this.glow ? 0.55 + 0.45 * Math.sin(this.phase * 1.4) : 1;
    const a = this.alpha * pulse;

    ctx.save();
    ctx.globalAlpha = a;

    // Panel background
    ctx.fillStyle = `rgba(${c.r},${c.g},${c.b},0.06)`;
    ctx.strokeStyle = `rgba(${c.r},${c.g},${c.b},0.28)`;
    ctx.lineWidth = 0.8;
    this._roundRect(ctx, this.x, this.y, this.w + 24, this.h, 7);
    ctx.fill();
    ctx.stroke();

    // Glow halo
    if (this.glow) {
      ctx.shadowColor = `rgb(${c.r},${c.g},${c.b})`;
      ctx.shadowBlur = 14;
    }

    // Code text
    ctx.font = `${this.fontSize}px "Fira Code", "Cascadia Code", "SF Mono", monospace`;
    ctx.fillStyle = `rgb(${c.r},${c.g},${c.b})`;

    this.lines.forEach((line, i) => {
      // Syntax-ish coloring: keywords slightly brighter
      const kw = /(function|const|let|var|class|import|export|type|return|while|for|if|await|SELECT|FROM|WHERE|INSERT|DROP|@keyframes)\b/;
      if (kw.test(line)) {
        const bc = lerpColor(c, { r: 255, g: 255, b: 255 }, 0.35);
        ctx.fillStyle = `rgb(${bc.r},${bc.g},${bc.b})`;
      } else {
        ctx.fillStyle = `rgb(${c.r},${c.g},${c.b})`;
      }
      ctx.fillText(line, this.x + 12, this.y + 14 + i * this.lineH + this.fontSize);
    });

    ctx.restore();
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}

// Particle sparks
class Spark {
  constructor(canvas) {
    this.canvas = canvas;
    this.reset(true);
  }
  reset(init = false) {
    const { width, height } = this.canvas;
    this.x = Math.random() * width;
    this.y = init ? Math.random() * height : height + 4;
    this.r = 1 + Math.random() * 1.8;
    this.vy = -(0.3 + Math.random() * 0.9);
    this.vx = (Math.random() - 0.5) * 0.4;
    this.life = 1;
    this.decay = 0.003 + Math.random() * 0.006;
  }
  update() {
    this.x += this.vx;
    this.y += this.vy;
    this.life -= this.decay;
    if (this.life <= 0) this.reset();
  }
  draw(ctx) {
    ctx.save();
    ctx.globalAlpha = this.life * 0.7;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.r, 0, Math.PI * 2);
    const hue = 10 + Math.random() * 20;
    ctx.fillStyle = `hsl(${hue},100%,62%)`;
    ctx.shadowColor = `hsl(${hue},100%,55%)`;
    ctx.shadowBlur = 6;
    ctx.fill();
    ctx.restore();
  }
}

function initCanvas() {
  const canvas = document.getElementById("bgCanvas");
  const ctx = canvas.getContext("2d");

  const resize = () => {
    canvas.width  = window.innerWidth;
    canvas.height = window.innerHeight;
  };
  resize();
  window.addEventListener("resize", resize);

  const BLOCK_COUNT = 18;
  const SPARK_COUNT = 60;
  const blocks = Array.from({ length: BLOCK_COUNT }, () => new Block(canvas));
  const sparks = Array.from({ length: SPARK_COUNT }, () => new Spark(canvas));

  let last = performance.now();

  const draw = (now) => {
    const dt = now - last;
    last = now;

    // Dark background gradient — Travis vibe
    const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    grad.addColorStop(0,   "#04060b");
    grad.addColorStop(0.4, "#0a0208");
    grad.addColorStop(0.75,"#110209");
    grad.addColorStop(1,   "#07030a");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle red center glow
    const radial = ctx.createRadialGradient(
      canvas.width * 0.62, canvas.height * 0.42, 0,
      canvas.width * 0.62, canvas.height * 0.42, canvas.height * 0.75
    );
    radial.addColorStop(0,   "rgba(180,10,10,0.18)");
    radial.addColorStop(0.5, "rgba(100,5,5,0.08)");
    radial.addColorStop(1,   "rgba(0,0,0,0)");
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Sparks
    sparks.forEach(s => { s.update(); s.draw(ctx); });

    // Code blocks
    blocks.forEach(b => { b.update(dt); b.draw(ctx); });

    requestAnimationFrame(draw);
  };

  requestAnimationFrame(draw);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initCanvas);
} else {
  initCanvas();
}
