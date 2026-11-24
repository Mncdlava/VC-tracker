// The home-page particle wave, ported from prototype/wave-animation.jsx.
// Same shader and settings; three.js is imported as a module instead of a
// global, and the canvas follows its container's size.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';

interface Props {
  pointSize?: number;
  waveSpeed?: number;
  waveIntensity?: number;
  particleColor?: string;
  gridDistance?: number;
}

export default function WaveAnimation({ pointSize = 1.5, waveSpeed = 2, waveIntensity = 8, particleColor = '#ffffff', gridDistance = 5 }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || 520;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const fov = 60;
    const dist = h / 2 / Math.tan((fov / 2) * (Math.PI / 180));

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return; // no WebGL: the hero simply shows the title on the dark background
    }
    renderer.setSize(w, h);
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(window.devicePixelRatio);
    container.appendChild(renderer.domElement);

    const camera = new THREE.PerspectiveCamera(fov, w / h, 1, dist * 2);
    camera.position.set(0, 0, 10);
    const scene = new THREE.Scene();

    // The grid is sized once for the widest likely screen so resizing never shows its edge.
    const gridWidth = 400 * (Math.max(w, 1920) / h);
    const depth = 400;
    const positions: number[] = [];
    for (let x = 0; x < gridWidth; x += gridDistance) {
      for (let z = 0; z < depth; z += gridDistance) positions.push(-gridWidth / 2 + x, -30, -depth / 2 + z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        u_time: { value: 0 },
        u_point_size: { value: pointSize },
        u_color: { value: new THREE.Color(particleColor) },
      },
      vertexShader: `
        #define M_PI 3.1415926535897932384626433832795
        precision mediump float;
        uniform float u_time;
        uniform float u_point_size;
        void main() {
          vec3 p = position;
          p.y += (
            cos(p.x / M_PI * ${waveIntensity.toFixed(1)} + u_time * ${waveSpeed.toFixed(1)}) +
            sin(p.z / M_PI * ${waveIntensity.toFixed(1)} + u_time * ${waveSpeed.toFixed(1)})
          );
          gl_PointSize = u_point_size;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        precision mediump float;
        uniform vec3 u_color;
        void main() { gl_FragColor = vec4(u_color, 1.0); }
      `,
    });
    const mesh = new THREE.Points(geo, mat);
    scene.add(mesh);

    const clock = new THREE.Clock();
    let frame = 0;
    const render = () => {
      mat.uniforms.u_time.value = clock.getElapsedTime();
      renderer.render(scene, camera);
      if (!reduceMotion) frame = requestAnimationFrame(render);
    };
    render();

    const ro = new ResizeObserver(() => {
      const nw = container.clientWidth, nh = container.clientHeight;
      if (!nw || !nh) return;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      if (reduceMotion) renderer.render(scene, camera);
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
      container.removeChild(renderer.domElement);
      renderer.dispose();
      geo.dispose();
      mat.dispose();
    };
  }, [pointSize, waveSpeed, waveIntensity, particleColor, gridDistance]);

  return <div ref={ref} className="hero-canvas" aria-hidden="true" />;
}
