import * as T from 'three';
import { defineScene } from 'framejet/scene';

// One draw call for the entire sculpture. No new geometry or materials per frame.
export default defineScene({
  width: 1920,
  height: 1080,
  duration: 12,
  fps: 30,
  setup({ canvas, width, height, duration, random, props }) {
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(width, height, false);
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    const scene = new T.Scene();
    scene.background = new T.Color(props.background ?? '#080b1b');
    scene.fog = new T.FogExp2(scene.background, 0.032);
    const camera = new T.PerspectiveCamera(38, width / height, 0.05, 60);
    camera.position.z = 9.7 * Math.max(1, height / width);
    scene.add(new T.HemisphereLight(0xf4f3ff, 0x46347a, 1.6));
    function softbox(x, y, z, color, intensity) {
      const light = new T.DirectionalLight(color, intensity);
      light.position.set(x, y, z);
      scene.add(light);
    }
    softbox(-3, 6, 3, 0xffe8ce, 3.1);
    softbox(3, -2, 1, 0x70cfff, 1.8);
    softbox(1, 1, -3, 0xd9baff, 5);
    const segments = 240,
      tau = 2 * Math.PI;
    const ribs = new T.InstancedMesh(
      new T.SphereGeometry(1, 30, 16),
      new T.MeshStandardMaterial({ roughness: 0.28, metalness: 0.28 }),
      segments,
    );
    const dummy = new T.Object3D(),
      color = new T.Color();
    const knot = (a) => {
      const r = 1.57 + 0.62 * Math.cos(3 * a);
      return new T.Vector3(r * Math.cos(2 * a), r * Math.sin(2 * a), 0.88 * Math.sin(3 * a));
    };
    const palette = ['#ff6437', '#ffb460', '#ff4583', '#8d53ff', '#3387ff', '#66edff', '#ff6437'].map(
      (x) => new T.Color(x),
    );
    for (let i = 0; i < segments; i++) {
      const a = (tau * i) / segments;
      dummy.position.copy(knot(a));
      dummy.lookAt(knot(a + 0.001));
      const radius = 0.43 + 0.09 * Math.sin(9 * a);
      dummy.scale.set(radius, radius, 0.047);
      dummy.updateMatrix();
      ribs.setMatrixAt(i, dummy.matrix);
      const x = (i / segments) * 6,
        j = Math.floor(x);
      ribs.setColorAt(i, color.copy(palette[j]).lerp(palette[j + 1], x - j));
    }
    scene.add(ribs);
    const dust = new T.BufferGeometry();
    dust.setAttribute(
      'position',
      new T.Float32BufferAttribute(
        Array.from({ length: 4800 }, () => random() * 28 - 14),
        3,
      ),
    );
    const stars = new T.Points(
      dust,
      new T.PointsMaterial({ color: 0xa4b5ff, size: 0.019, transparent: true, opacity: 0.63 }),
    );
    stars.position.z = -12;
    scene.add(stars);
    return ({ time }) => {
      const a = (tau * time) / duration;
      ribs.rotation.set(0.32 + 0.41 * Math.sin(a), a, 0.17 + 0.24 * Math.cos(2 * a));
      stars.rotation.z = -a;
      renderer.render(scene, camera);
    };
  },
});
