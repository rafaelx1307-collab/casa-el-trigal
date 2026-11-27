// Casa de ejemplo hecha con cajas, en metros (Y arriba).
// Sigue las mismas reglas de nombres que un modelo subido:
//   "Puerta ..."            -> puerta que gira (bisagra en un extremo)
//   "Puerta corrediza ..."  -> puerta que se desliza
//   "Luz ..."               -> lámpara con luz que se enciende/apaga
//   "inicio"                -> punto donde se empieza a caminar
import * as THREE from 'three';

export function buildDemoHouse() {
  const g = new THREE.Group();
  g.name = 'Casa de ejemplo';

  const M = (name, color, roughness = 0.85, metalness = 0, extra = {}) =>
    new THREE.MeshStandardMaterial({ name, color, roughness, metalness, ...extra });

  const mat = {
    muro: M('Muro exterior', 0xe8e2d6, 0.92),
    muroInt: M('Muro interior', 0xf2efe9, 0.92),
    piso: M('Piso madera', 0xa0714c, 0.55),
    losa: M('Hormigon', 0x9c9a95, 0.95),
    cielo: M('Cielo raso', 0xf6f5f1, 0.95),
    cubierta: M('Cubierta techo', 0x3c3e42, 0.8),
    puerta: M('Puerta madera', 0x6a4a30, 0.5),
    manija: M('Metal manillas', 0xcfcfcf, 0.25, 1),
    marco: M('Marco aluminio', 0x2a2a2a, 0.4, 0.8),
    vidrio: M('Vidrio', 0xcfe3ee, 0.05, 0, { transparent: true, opacity: 0.22, depthWrite: false }),
    sofa: M('Tela sofa', 0x56656e, 0.95),
    cojin: M('Tela cojines', 0xc9a66b, 0.95),
    mesa: M('Madera mesa', 0x8a5a3b, 0.45),
    cama: M('Ropa de cama', 0xe6dfd2, 0.95),
    cabecero: M('Cabecero', 0x7b6a58, 0.8),
    meson: M('Meson cocina', 0x2d2d2d, 0.25, 0.1),
    mueble: M('Mueble cocina', 0xd8d0c2, 0.6),
    lampara: M('Lampara', 0xffffff, 0.4),
    tronco: M('Tronco', 0x5a4232, 0.95),
    follaje: M('Follaje', 0x4f6b3a, 0.95),
    camino: M('Camino', 0xb5b0a6, 0.95),
  };

  const box = (name, m, x0, y0, z0, x1, y1, z1, parent = g) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), m);
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    mesh.name = name;
    parent.add(mesh);
    return mesh;
  };

  const H = 2.7, T = 0.15;

  // Losa, piso, cielo y cubierta
  box('Losa', mat.losa, -0.2, -0.2, -0.2, 10.2, 0, 8.2);
  box('Piso', mat.piso, 0, 0, 0, 10, 0.012, 8);
  box('Cielo', mat.cielo, 0, H - 0.02, 0, 10, H, 8);
  box('Cubierta', mat.cubierta, -0.5, H, -0.5, 10.5, H + 0.25, 8.5);
  box('Camino', mat.camino, 1, -0.2, 8.2, 2, -0.08, 13);

  // Muro con vanos. axis 'x' = corre a lo largo de X en z = fixed; 'z' = a lo largo de Z en x = fixed.
  // vanos: { c: centro, w: ancho, b: alto antepecho, t: alto dintel }
  function wall(name, m, axis, fixed, from, to, vanos = []) {
    const seg = (s, e, y0, y1) => {
      if (e - s < 1e-3 || y1 - y0 < 1e-3) return;
      if (axis === 'x') box(name, m, s, y0, fixed - T / 2, e, y1, fixed + T / 2);
      else box(name, m, fixed - T / 2, y0, s, fixed + T / 2, y1, e);
    };
    let cur = from;
    for (const o of [...vanos].sort((a, b) => a.c - b.c)) {
      const a = o.c - o.w / 2, b = o.c + o.w / 2;
      seg(cur, a, 0, H);
      seg(a, b, 0, o.b);
      seg(a, b, o.t, H);
      cur = b;
    }
    seg(cur, to, 0, H);
  }

  // Ventana fija: vidrio + marco
  function ventana(name, axis, fixed, c, w, b, t) {
    const v = new THREE.Group(); v.name = name; g.add(v);
    const a = c - w / 2, e = c + w / 2, f = 0.05;
    if (axis === 'x') {
      box('Vidrio', mat.vidrio, a, b, fixed - 0.01, e, t, fixed + 0.01, v);
      box('Marco', mat.marco, a, b, fixed - 0.04, e, b + f, fixed + 0.04, v);
      box('Marco', mat.marco, a, t - f, fixed - 0.04, e, t, fixed + 0.04, v);
      box('Marco', mat.marco, a, b, fixed - 0.04, a + f, t, fixed + 0.04, v);
      box('Marco', mat.marco, e - f, b, fixed - 0.04, e, t, fixed + 0.04, v);
    } else {
      box('Vidrio', mat.vidrio, fixed - 0.01, b, a, fixed + 0.01, t, e, v);
      box('Marco', mat.marco, fixed - 0.04, b, a, fixed + 0.04, b + f, e, v);
      box('Marco', mat.marco, fixed - 0.04, t - f, a, fixed + 0.04, t, e, v);
      box('Marco', mat.marco, fixed - 0.04, b, a, fixed + 0.04, t, a + f, v);
      box('Marco', mat.marco, fixed - 0.04, b, e - f, fixed + 0.04, t, e, v);
    }
  }

  // Puerta abatible como grupo (hoja + manilla), para probar jerarquías
  function puerta(name, axis, fixed, c, w, t) {
    const d = new THREE.Group(); d.name = name; g.add(d);
    const a = c - w / 2 + 0.01, e = c + w / 2 - 0.01;
    if (axis === 'x') {
      box('Hoja', mat.puerta, a, 0.015, fixed - 0.02, e, t - 0.01, fixed + 0.02, d);
      box('Manilla', mat.manija, e - 0.12, 1.0, fixed - 0.07, e - 0.06, 1.04, fixed + 0.07, d);
    } else {
      box('Hoja', mat.puerta, fixed - 0.02, 0.015, a, fixed + 0.02, t - 0.01, e, d);
      box('Manilla', mat.manija, fixed - 0.07, 1.0, e - 0.12, fixed + 0.07, 1.04, e - 0.06, d);
    }
  }

  // Muro sur (frente, z = 8): puerta principal + 2 ventanas
  wall('Muro exterior', mat.muro, 'x', 8, -T / 2, 10 + T / 2, [
    { c: 1.5, w: 1.0, b: 0, t: 2.1 },
    { c: 4.0, w: 2.2, b: 0.6, t: 2.3 },
    { c: 8.0, w: 1.6, b: 0.9, t: 2.2 },
  ]);
  puerta('Puerta principal', 'x', 8, 1.5, 1.0, 2.1);
  ventana('Ventana sala', 'x', 8, 4.0, 2.2, 0.6, 2.3);
  ventana('Ventana dormitorio', 'x', 8, 8.0, 1.6, 0.9, 2.2);

  // Muro norte (z = 0): corrediza a terraza, ventana cocina, ventana dormitorio
  wall('Muro exterior', mat.muro, 'x', 0, -T / 2, 10 + T / 2, [
    { c: 2.0, w: 2.0, b: 0, t: 2.2 },
    { c: 4.8, w: 1.2, b: 1.1, t: 2.1 },
    { c: 8.0, w: 1.6, b: 0.9, t: 2.2 },
  ]);
  ventana('Ventana cocina', 'x', 0, 4.8, 1.2, 1.1, 2.1);
  ventana('Ventana dormitorio norte', 'x', 0, 8.0, 1.6, 0.9, 2.2);
  // Corrediza: hoja fija (derecha) + hoja móvil (izquierda, se desliza hacia +X)
  {
    const fija = new THREE.Group(); fija.name = 'Paño fijo terraza'; g.add(fija);
    box('Vidrio', mat.vidrio, 2.0, 0.02, 0.025, 3.0, 2.18, 0.045, fija);
    box('Marco', mat.marco, 2.0, 0.0, 0.015, 3.0, 0.05, 0.055, fija);
    box('Marco', mat.marco, 2.0, 2.15, 0.015, 3.0, 2.2, 0.055, fija);
    box('Marco', mat.marco, 2.95, 0.0, 0.015, 3.0, 2.2, 0.055, fija);
    const mov = new THREE.Group(); mov.name = 'Puerta corrediza terraza'; g.add(mov);
    box('Vidrio', mat.vidrio, 1.0, 0.02, -0.045, 2.05, 2.18, -0.025, mov);
    box('Marco', mat.marco, 1.0, 0.0, -0.055, 2.05, 0.05, -0.015, mov);
    box('Marco', mat.marco, 1.0, 2.15, -0.055, 2.05, 2.2, -0.015, mov);
    box('Marco', mat.marco, 1.0, 0.0, -0.055, 1.05, 2.2, -0.015, mov);
    box('Marco', mat.marco, 2.0, 0.0, -0.055, 2.05, 2.2, -0.015, mov);
  }

  // Muros oeste (x = 0) y este (x = 10)
  wall('Muro exterior', mat.muro, 'z', 0, T / 2, 8 - T / 2, [{ c: 4.0, w: 2.0, b: 0.9, t: 2.2 }]);
  ventana('Ventana oeste', 'z', 0, 4.0, 2.0, 0.9, 2.2);
  wall('Muro exterior', mat.muro, 'z', 10, T / 2, 8 - T / 2, [{ c: 4.0, w: 1.4, b: 0.9, t: 2.2 }]);
  ventana('Ventana este', 'z', 10, 4.0, 1.4, 0.9, 2.2);

  // Tabique interior (x = 6) con puerta al dormitorio
  wall('Muro interior', mat.muroInt, 'z', 6, T / 2, 8 - T / 2, [{ c: 5.5, w: 0.9, b: 0, t: 2.1 }]);
  puerta('Puerta dormitorio', 'z', 6, 5.5, 0.9, 2.1);

  // Muebles: sala
  box('Sofa base', mat.sofa, 0.5, 0, 5.7, 3.0, 0.42, 6.6);
  box('Sofa respaldo', mat.sofa, 0.5, 0.42, 6.38, 3.0, 0.85, 6.6);
  box('Sofa brazo', mat.sofa, 0.5, 0.42, 5.7, 0.7, 0.62, 6.38);
  box('Sofa brazo', mat.sofa, 2.8, 0.42, 5.7, 3.0, 0.62, 6.38);
  box('Cojin', mat.cojin, 0.8, 0.42, 6.15, 1.2, 0.75, 6.35);
  box('Cojin', mat.cojin, 2.3, 0.42, 6.15, 2.7, 0.75, 6.35);
  box('Mesa centro', mat.mesa, 1.2, 0.0, 4.4, 2.3, 0.4, 5.1);

  // Comedor
  box('Mesa comedor', mat.mesa, 3.6, 0.72, 2.1, 5.0, 0.76, 3.0);
  for (const [x, z] of [[3.65, 2.15], [4.9, 2.15], [3.65, 2.9], [4.9, 2.9]]) box('Pata mesa', mat.mesa, x, 0, z, x + 0.05, 0.72, z + 0.05);

  // Cocina
  box('Mueble cocina', mat.mueble, 3.9, 0, 0.08, 5.9, 0.86, 0.68);
  box('Meson', mat.meson, 3.88, 0.86, 0.075, 5.92, 0.9, 0.7);

  // Dormitorio
  box('Cama', mat.cama, 7.2, 0, 1.0, 9.2, 0.55, 3.1);
  box('Cabecero', mat.cabecero, 7.1, 0, 0.9, 9.3, 1.1, 1.0);

  // Lámparas (todas comparten el material "Lampara"; el visor lo clona por lámpara)
  const plafon = (name, x, z, r = 0.22) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.06, 32), mat.lampara);
    m.position.set(x, H - 0.05, z); m.name = name; g.add(m);
  };
  plafon('Luz sala', 1.8, 5.0);
  plafon('Luz cocina', 4.9, 1.0, 0.16);
  plafon('Luz dormitorio', 8.1, 4.2);
  {
    const colg = new THREE.Group(); colg.name = 'Luz comedor colgante'; g.add(colg);
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.8, 6), mat.marco);
    cable.position.set(4.3, H - 0.4, 2.55); colg.add(cable);
    const pantalla = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.22, 32, 1, true), mat.lampara);
    pantalla.position.set(4.3, H - 0.88, 2.55); colg.add(pantalla);
  }
  box('Luz exterior', mat.lampara, 0.75, 2.05, 8.08, 0.95, 2.25, 8.16);

  // Árbol para ver sombras
  const tronco = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 2.2, 10), mat.tronco);
  tronco.position.set(-3.2, -0.2 + 1.1, 3); tronco.name = 'Arbol tronco'; g.add(tronco);
  const copa = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 1), mat.follaje);
  copa.position.set(-3.2, 2.9, 3); copa.name = 'Arbol copa'; g.add(copa);

  // Punto de inicio al caminar: frente a la puerta principal
  const inicio = new THREE.Object3D(); inicio.name = 'inicio';
  inicio.position.set(1.5, -0.08, 11.5);
  g.add(inicio);

  return g;
}
