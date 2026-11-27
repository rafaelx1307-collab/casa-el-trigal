# Visor de casa 3D (three.js)

Página web para recorrer un modelo 3D: caminar adentro, abrir puertas, encender luces,
cambiar materiales, mover el sol y guardar vistas. No necesita instalar nada (three.js se carga desde internet).

## Abrir

Doble clic en `abrir.bat` → abre http://localhost:8124 en el navegador.
(Necesita un servidor local; abrir `index.html` directo no funciona por seguridad del navegador.)

- `abrir-casa-el-trigal.bat` abre directo la Casa El Trigal.
- Cualquier modelo dentro de `modelos\` se abre con `http://localhost:8124/?modelo=modelos/ARCHIVO.glb`.

## Exportar desde Blender (escenas pesadas con Cosmos)

```
cd "carpeta del .blend"
copy MiCasa.blend _copia_visor.blend
"C:\Program Files\Blender Foundation\Blender 4.3\blender.exe" -b --factory-startup _copia_visor.blend -P "C:\Users\Personal\Documents\visor-casa-3d\herramientas\blend_a_glb.py" -- "C:\Users\Personal\Documents\visor-casa-3d\modelos\MiCasa.glb"
del _copia_visor.blend
```

`herramientas/blend_a_glb.py` (nunca guarda el .blend):
- borra lo que no sale en render, el sol y las luces de área (el visor pone su sol);
- reduce mallas de más de 20 mil caras (árboles de 1,5 M → 75 mil);
- agrupa piezas sueltas `Puerta_NNN_...` en una puerta con bisagra (marco fijo; dobles/plegables en 2 hojas);
- respeta los empties `Bisagra ...` que ya tengas armados (los deja cerrados);
- une lo estático de las colecciones `Casa` y `Entorno`;
- texturas a 1024 px JPEG, compresión Draco;
- agrega `inicio` (frente a "Puerta calle") y `encuadre` (caja de la casa sin el entorno).

Casa El Trigal (2026-11-27): 21,4 M caras / 3.083 objetos → 2,1 M triángulos / 727 piezas, 49 MB, ~6-16 min de exportación.

El script también:
- quita la capa procedural de imperfección de los materiales (ruido + degradé + bisel), que glTF no entiende y dejaba los colores en blanco;
- calcula la rugosidad como en Blender (nodo matemático evaluado con el promedio de la textura);
- acerca las UV a 0 y las comprime con 18 bits (las UV en metros de Rhino se veían estiradas);
- guarda el ángulo de apertura de las bisagras animadas; las puertas plegables se recogen como acordeón.
Las cámaras del .blend aparecen en "Vistas guardadas".

## Exportar desde Rhino 8

1. Selecciona la casa → `Archivo > Exportar seleccionados` → **glTF binario (.glb)**.
2. En las opciones deja activado **"Map Rhino Z to glTF Y"** (si no, marca "Z arriba" en el visor).
3. Arrastra el `.glb` a la página (o botón "Subir modelo").

Unidades: el visor adivina (mm / cm / m) por el tamaño. Si se ve gigante o diminuta, elige la unidad a mano.

## Nombres que el visor reconoce

Pon el nombre en Rhino: `Propiedades > Nombre` del objeto (o del bloque).

| Nombre contiene | Qué hace |
|---|---|
| `Puerta ...` / `Door ...` | Gira 90° con bisagra en el extremo izquierdo (o el de menor X/Z) |
| `Puerta ... derecha` | Bisagra en el otro extremo |
| `Puerta corrediza ...` | Se desliza en vez de girar |
| `Luz ...`, `Lampara ...`, `Foco ...`, `Aplique ...`, `Spot ...` | Lámpara con luz que se enciende/apaga |
| Material llamado `Luz`, `Emisivo`, `Bombilla`, `Neon` | También crea luz (une piezas a menos de 60 cm) |
| `Vidrio` / `Glass` (objeto o material) | Transparente, no bloquea el sol |
| `inicio` (un punto) | Donde empiezas a caminar |
| `encuadre` (empty, escala = medio tamaño) | Zona que enfocan la vista General y la sombra |
| Empty con el origen en la bisagra | La puerta gira en ese punto (Blender) |
| Cámaras | Aparecen como vistas |

- Si la puerta abre hacia el lado equivocado: botón ⇄ en la sección **Puertas**.
- Los grupos en plural (`Puertas`, `Luces`) se tratan como carpetas, no como un solo objeto.
- Máximo 32 luces reales (más es lento); las demás solo brillan.

## Controles

- **Caminar** empieza donde está la cámara (o donde mira, si estás muy alto); ya no vuelve a la puerta.
- **Orbitar**: arrastrar gira, rueda acerca, clic derecho desplaza. **Doble clic en un piso** = entrar caminando ahí.
- **Caminar**: WASD o flechas, Shift corre, Espacio salta. Clic captura el mouse (Esc lo suelta). Sin captura, arrastrar también mira.
- **Clic** en puertas y lámparas para usarlas (en Caminar: apuntar con el punto central, clic o tecla E).
- **Clic en cualquier objeto** (Orbitar): salta a su material en el panel (color, rugosidad, metal, opacidad, paleta, restablecer).
- **Sol**: hora solar, fecha, latitud (por defecto Santiago −33,45) y giro del norte. El norte del modelo es −Y en Rhino (−Z en el visor).
- **Vistas guardadas**: se guardan en el navegador, por nombre de archivo. Pueden incluir la hora del sol.
- **Captura**: descarga un PNG de lo que se ve.

## Modo edición (botón Editar)

Activa **Editar** y haz **clic derecho**:
- **Sobre un objeto**: abanico de muestras con el original, 4 tonos del mismo color (más claro → más oscuro) y 20 colores de carta (Blanco hueso, Greige, Verde salvia, Terracota, Nogal…). Con textura, el color la tiñe.
- **Sobre una lámpara**: abanico de luz con 3 cálidos (2200–3000 K), 3 neutros (3500–4500 K) y 3 fríos (5000–6500 K), más la intensidad.

Controles: **rueda** o **◄ ►** recorre (se ve en vivo), **▲ ▼** o Shift+rueda cambia la intensidad de la luz, **clic** confirma, **clic derecho** o Esc cancela.

## Ajustes útiles

- **Corte**: corta la casa a una altura (2,3 m por defecto) para ver la planta desde arriba.
- **Sombras de contacto (AO)**: oscurece rincones y uniones. Si va lento, baja sola a calidad baja y después la resolución.
- Bajo techo el visor baja el reflejo del cielo y agrega un rebote cálido (si no, los interiores se ven azulados y la madera plateada).

## Archivos

- `index.html` – panel y estructura
- `style.css` – estilo
- `main.js` – visor (carga, caminar, choques, puertas, luces, sol, materiales, vistas)
- `demo.js` – casa de ejemplo hecha en código (sirve de referencia de nombres)

## Publicar en internet (GitHub Pages)

Link público: **https://rafaelx1307-collab.github.io/casa-el-trigal/** (abre la Casa El Trigal; `?modelo=demo` abre la casa de ejemplo).
Repositorio: https://github.com/rafaelx1307-collab/casa-el-trigal (público; no se suben `herramientas/` ni los .bat).

Para publicar cambios (desde esta carpeta):
```
git add -A
git commit -m "Cambios del visor"
git push
```
GitHub Pages se actualiza solo en ~1 minuto.

**Versión liviana** (la que abre por defecto): `modelos/Casa_el_Trigal_liviano.glb`, 19 MB, texturas 512 px WebP y la mitad de triángulos (la completa de 49 MB cerraba la página en celulares y gráficas integradas por falta de memoria). La completa se abre con `?calidad=alta` o el botón del panel. Se regenera desde la completa con:
```
cd herramientas\gltf
npx gltf-transform resize ..\..\modelos\Casa_el_Trigal.glb a.glb --width 512 --height 512
npx gltf-transform weld a.glb b.glb
npx gltf-transform simplify b.glb c.glb --ratio 0.5 --error 0.0005
npx gltf-transform webp c.glb d.glb --quality 80
npx gltf-transform draco d.glb ..\..\modelos\Casa_el_Trigal_liviano.glb --quantize-texcoord 18
``` Un modelo nuevo de ~50 MB tarda en subir (con la conexión actual, más de 10 min).
Ojo: es público, cualquiera con el link puede ver y descargar el modelo.

## Pendiente / ideas

- Oclusión ambiental (SSAO) para interiores más realistas.
- Guardar también colores de materiales y estado de luces en cada vista.
- Precargar un modelo fijo (para mostrar un proyecto a un cliente con un link).
