import { defineScene } from 'framejet/scene';

export default defineScene({
  width: 1920,
  height: 1080,
  fps: 30,
  duration: 10,
  setup({ canvas, width, height, props }) {
    const c = canvas.getContext('2d', { alpha: false });
    const size = Math.min(width, height);
    c.translate(width / 2, height / 2);
    c.scale(size, size);
    const bg = c.createLinearGradient(-0.5, -0.5, 0.7, 0.6);
    bg.addColorStop(0, '#142145');
    bg.addColorStop(1, '#070a1a');
    return ({ time }) => {
      const phase = (time * Math.PI) / 5;
      c.fillStyle = bg;
      c.fillRect(-width / size, -height / size, (width * 2) / size, (height * 2) / size);
      c.lineWidth = 0.002;
      for (let i = 0; i < 64; i++) {
        const f = i / 64;
        c.strokeStyle = 'hsl(' + (172 + 138 * f) + ' 90% 70% / .8)';
        c.beginPath();
        for (let j = 0; j <= 200; j++) {
          const a = (j * Math.PI) / 100,
            r =
              0.218 +
              f * 0.27 +
              Math.sin(5 * a + phase + f * 8) * 0.048 +
              Math.cos(3 * a - phase * 2 + f * 6) * 0.03;
          c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        c.closePath();
        c.stroke();
      }
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#f3f6ff';
      c.font = '600 .052px sans-serif';
      c.fillText(props.title ?? 'Ripple', 0, 0, 0.28);
    };
  },
});
