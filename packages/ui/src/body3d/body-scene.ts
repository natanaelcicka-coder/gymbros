// Escena del visor 3D de "Mi progreso": cámara, luces, materiales y controles. La geometría la da @gymbros/core.
// Es código imperativo a propósito: React solo le pasa las props nuevas y la escena decide qué rehacer.
import {
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DynamicDrawUsage,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshPhongMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderChunk,
  ShaderMaterial,
  Spherical,
  TextureLoader,
  Vector3,
  WebGLRenderer,
  type Texture,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  BODY_LIMITS,
  BODY_SHAPE_NEUTRAL,
  sameBodyShape,
  type BodyMeasures,
  type BodySex,
  type BodyShape,
} from '@gymbros/core';
import {
  createMannequin,
  hasMannequinTemplate,
  loadMannequinTemplate,
  mannequinAsset,
  mannequinZone,
  type Mannequin,
  type MannequinZoneKey,
} from '@gymbros/core/body-model';

export type BodyView = 'front' | 'side' | 'back' | 'quarter';

export type BodySceneProps = {
  sex: BodySex;
  measures: BodyMeasures;
  /** Ajustes de músculo y grasa por zona del cuerpo actual. */
  shape: BodyShape;
  /** El inicial lleva su propia forma (sin forma = la neutra). */
  compare: { measures: BodyMeasures; mode: 'ghost' | 'side'; shape?: BodyShape } | null;
  view: BodyView;
  /** Zona resaltada: la de una medida o la de un ajuste de forma. */
  highlight: MannequinZoneKey | null;
};

export type BodyScene = {
  /** Props nuevas: compara por valor y solo rehace lo que cambió (deformar, comparar, girar o resaltar). */
  update(props: BodySceneProps): void;
  /** Teclado: gira la cámara (radianes) y hace zoom (factor sobre la distancia). */
  nudge(dTheta: number, dPhi: number, zoomFactor: number): void;
  resetView(): void;
  dispose(): void;
};

type Options = {
  /** Contenedor del visor: de acá salen los tokens de color y es quien tiene el foco. */
  root: HTMLElement;
  /** Donde se cuelga el lienzo. */
  host: HTMLElement;
  /** Rótulos de la comparación lado a lado (HTML superpuesto). */
  tags: { initial: HTMLElement; current: HTMLElement };
  props: BodySceneProps;
  /** Ya hay una figura dibujada. */
  onReady(): void;
  /**
   * No hay figura para mostrar todavía (la primera vez, o se eligió el otro sexo y su modelo se está bajando).
   * `progress`: fracción del modelo bajada (0 a 1), o null si ya bajó y se está armando.
   */
  onLoading(progress: number | null): void;
  /** No se pudo armar o dibujar la figura. El error es de geometría o de WebGL: no lleva datos de la persona. */
  onFail(error: unknown): void;
  /** El navegador se llevó el contexto WebGL (true) o lo devolvió (false). */
  onContextLost(lost: boolean): void;
};

const FOV = 28;
// El alto del cuadro no baja de esto: una persona baja se ve algo más baja, pero sin quedar perdida en el visor
// (con 1,86 una de 1,40 ocupaba el 60 % del alto). La diferencia de altura se lee en la comparación lado a lado.
const MIN_FRAME = 1.6;
// Grados alrededor del cuerpo; el cuerpo mira a +Z. De perfil mira hacia la izquierda.
const VIEW_ANGLE: Record<BodyView, number> = { front: 0, quarter: 35, side: 90, back: 180 };
const PHI0 = Math.PI / 2 - (4 * Math.PI) / 180; // cámara apenas por encima del horizonte
const MIN_POLAR = Math.PI * 0.22;
// La cámara no baja del horizonte: desde abajo del piso el halo se veía de canto, como una banda que cruzaba el visor.
const MAX_POLAR = Math.PI * 0.5;
const MIN_ZOOM = 0.3; // lo más cerca: 30 % de la distancia que encuadra el cuerpo entero
const SIDE_GAP = 0.14;
const MARGIN_X = 0.1; // aire a los costados: ahí va la marca de estatura
const TAG_HEADROOM = 0.14; // lugar para los rótulos "Inicial" y "Actual" sobre las cabezas
const VIEW_MS = 450;
// Cuánto pinta la zona resaltada: más, mientras se mueve un ajuste el relieve perdía contraste y los bordes rectos de
// la banda llamaban más la atención que el cambio.
const TINT = 0.5;
// Con una zona resaltada la cámara se acerca a ella: en el celular, un nivel de pecho o de brazos movía la silueta
// 1 o 2 píxeles y no se notaba.
const ZONE_ZOOM = 0.55;
const MAX_PIXEL_RATIO = 2;
const OUTLINE_PX = 2; // grosor del contorno de la comparación, en píxeles CSS
// Al acercar, la cámara deja de mirar a media altura y sube hacia la zona resaltada (fracción de la altura del
// cuerpo); sin esto el zoom iba siempre a la pelvis y no se podía ver de cerca cuello, pecho ni brazos.
const FOCUS: Record<MannequinZoneKey, number> = {
  height: 0.72,
  weight: 0.62,
  neck: 0.87,
  chest: 0.73,
  arm: 0.7,
  waist: 0.6,
  back: 0.8,
  abdomen: 0.58,
  arms: 0.62,
  legs: 0.3,
  glutes: 0.5,
  hips: 0.5,
  calves: 0.2,
  bust: 0.72,
};
const FOCUS_DEFAULT = 0.72; // sin zona resaltada: el pecho
// Partes que de frente casi no se ven: al resaltarlas la figura gira hacia donde se notan (grados, como VIEW_ANGLE),
// salvo que la persona ya haya elegido una vista que las muestra. Al soltarlas vuelve a la vista elegida.
const ZONE_TURN: Partial<Record<MannequinZoneKey, { angle: number; keep: readonly BodyView[] }>> = {
  glutes: { angle: 135, keep: ['side', 'back'] },
  calves: { angle: 135, keep: ['side', 'back'] },
  bust: { angle: 55, keep: ['side', 'quarter'] },
  abdomen: { angle: 70, keep: ['side', 'quarter'] },
  hips: { angle: 0, keep: ['front', 'back'] },
};

const sameMeasures = (a: BodyMeasures, b: BodyMeasures) =>
  a.height === b.height &&
  a.weight === b.weight &&
  a.neck === b.neck &&
  a.chest === b.chest &&
  a.arm === b.arm &&
  a.waist === b.waist &&
  a.back === b.back;

const sameShape = (a: BodyShape = BODY_SHAPE_NEUTRAL, b: BodyShape = BODY_SHAPE_NEUTRAL) => sameBodyShape(a, b);

/** Token de color del tema, leído del contenedor (hex o rgb()); si no se puede leer, el de respaldo. */
function token(style: CSSStyleDeclaration, name: string, fallback: string): Color {
  const raw = style.getPropertyValue(name).trim();
  return new Color(/^#[0-9a-f]{3,8}$|^rgba?\(/i.test(raw) ? raw : fallback);
}

/** Una figura: el cuerpo deformable, su malla y su sombra de contacto, en un grupo que gira sobre su propio eje. */
type Figure = {
  group: Group;
  mesh: Mesh<BufferGeometry, MeshPhongMaterial>;
  shadow: Mesh<PlaneGeometry, MeshBasicMaterial>;
  body: Mannequin | null;
  colors: Uint8Array;
};

export function createBodyScene(options: Options): BodyScene {
  const { root, host, tags } = options;
  let props = options.props;

  // El contexto se pide a mano: si el navegador no tiene WebGL 2 se sabe acá, sin que three escriba un error en la consola.
  const canvas = document.createElement('canvas');
  // Con MSAA: sin suavizado, en pantallas de densidad 2 (casi todos los celulares) la silueta y el contorno de la
  // comparación salían en escalera. La densidad se acota a 2 (ver resize): más que eso solo gasta batería.
  const attributes: WebGLContextAttributes = { alpha: true, antialias: true, depth: true, stencil: false };
  const context = canvas.getContext('webgl2', attributes);
  if (!context) throw new Error('sin WebGL 2');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  const renderer = new WebGLRenderer({ canvas, context, ...attributes });
  renderer.setClearColor(0x000000, 0); // fondo transparente: el degradado de estudio es del contenedor
  host.append(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 60);
  scene.add(camera);
  // Luz de estudio pegada a la cámara: el cuerpo se lee igual desde cualquier ángulo.
  // Principal alta y de costado + relleno desde abajo + dos contraluces: el relieve se lee como volumen, no como
  // aerógrafo, y el borde de la figura se despega del fondo de los dos lados. El relleno viene de abajo (el rebote del
  // piso): sin él, la cara de abajo de una panza grande llegaba a negro y se leía como un cinturón.
  const hemi = new HemisphereLight(0xffffff, 0x555a58, 1);
  const key = new DirectionalLight(0xffffff, 2.5);
  const fill = new DirectionalLight(0xffffff, 0.3);
  const rim = new DirectionalLight(0xffffff, 1.1);
  const rimLeft = new DirectionalLight(0xffffff, 0.6);
  key.position.set(-1, 0.6, 0.75);
  fill.position.set(0.5, -0.9, 0.7);
  rim.position.set(0.8, 0.45, -0.9);
  rimLeft.position.set(-0.9, 0.35, -0.8);
  scene.add(hemi);
  for (const light of [key, fill, rim, rimLeft]) camera.add(light, light.target);

  // Arcilla mate: brillo tenue y ancho (Phong con poco exponente; más liviano en celulares que el material físico).
  // Dos retoques del sombreado: la luz "envuelve" un poco el borde de sombra (sin eso la arcilla se veía de plástico,
  // con el terminador duro) y un brillo suave de canto, como el terciopelo de la arcilla, que dibuja la silueta.
  // El detalle fino (cara, manos, pliegues) viene del mapa de normales horneado en Blender, en espacio tangente: sigue a
  // la malla deformada. Su fuerza va por vértice (atributo "detail"): la grasa lo suaviza y el músculo lo marca.
  const skin = new MeshPhongMaterial({ color: 0xd8dbd8, specular: 0x161716, shininess: 10, vertexColors: true });
  const sheen = { value: new Color(0, 0, 0) };
  skin.onBeforeCompile = (shader) => {
    shader.uniforms.uSheen = sheen;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float detail;\nvarying float vDetail;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDetail = detail;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSheen;\nvarying float vDetail;')
      .replace(
        '#include <normal_fragment_maps>',
        ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * vDetail;'),
      )
      .replace(
        '#include <lights_phong_pars_fragment>',
        ShaderChunk.lights_phong_pars_fragment
          .replace(
            'vec3 irradiance = dotNL * directLight.color;',
            'vec3 irradiance = dotNL * directLight.color;\n' +
              'float wrapNL = saturate( ( dot( geometryNormal, directLight.direction ) + 0.35 ) / 1.35 );',
          )
          .replace(
            'reflectedLight.directDiffuse += irradiance *',
            'reflectedLight.directDiffuse += wrapNL * directLight.color *',
          ),
      )
      .replace(
        '#include <opaque_fragment>',
        'outgoingLight += uSheen * diffuseColor.rgb * pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 4.0 );\n' +
          '#include <opaque_fragment>',
      );
  };
  skin.customProgramCacheKey = () => 'gymbros-skin';
  // Un mapa por sexo, bajado una sola vez y solo cuando ese sexo se muestra. Si no llega, la figura se ve igual, sin
  // el detalle fino (no es motivo para dejar el visor vacío); la próxima vez que se pida ese sexo se reintenta.
  const normalMaps: Partial<Record<BodySex, Promise<Texture | null>>> = {};
  const loadNormalMap = (sex: BodySex) =>
    (normalMaps[sex] ??= new TextureLoader()
      .loadAsync(mannequinAsset(sex, 'normalMap').href)
      .then((texture) => {
        texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        return texture;
      })
      .catch(() => {
        delete normalMaps[sex];
        return null;
      }));
  let mapSex: BodySex | null = null;
  // Piso: un halo de luz y una sombra de contacto falsa (sin mapas de sombra: más liviano en celulares).
  const floorGeometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const blob = radialTexture();
  const shadowMaterial = new MeshBasicMaterial({ map: blob, color: 0x000000, transparent: true, depthWrite: false });
  const haloMaterial = new MeshBasicMaterial({ map: blob, color: 0xffffff, transparent: true, depthWrite: false });
  const halo = new Mesh(floorGeometry, haloMaterial);
  halo.position.y = -0.002;
  scene.add(halo);

  const makeFigure = (): Figure => {
    const mesh = new Mesh(new BufferGeometry(), skin);
    mesh.frustumCulled = false; // la geometría cambia con cada medida: no vale la pena recalcular la esfera
    mesh.visible = false; // hasta tener geometría: si three compila el material sin normales lo deja en sombreado plano
    const shadow = new Mesh(floorGeometry, shadowMaterial);
    shadow.position.y = -0.001;
    const group = new Group();
    group.add(mesh, shadow);
    group.visible = false;
    scene.add(group);
    return { group, mesh, shadow, body: null, colors: new Uint8Array(0) };
  };
  const current = makeFigure();
  const initial = makeFigure();

  // Comparación superpuesta: el cuerpo inicial se dibuja solo como su contorno de afuera, por encima del actual. Es la
  // técnica del casco invertido: las caras de atrás del inicial, corridas hacia afuera un grosor fijo en pantalla, se
  // ven solo donde asoman de su silueta (adentro las tapa la profundidad del propio inicial). Con el brillo de canto
  // salían también trazos sueltos adentro de la figura (hombro, axilas, entre brazo y tronco).
  const ghostColor = new Color(0xc8f032);
  const ghostMaterial = new ShaderMaterial({
    side: BackSide,
    uniforms: { tone: { value: ghostColor }, width: { value: 2 * OUTLINE_PX }, resolution: { value: [1, 1] } },
    vertexShader: `
      uniform float width;
      uniform vec2 resolution;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        // Corrido 1,5 cm hacia atrás: en los pliegues (oreja, axila, arriba del hombro) las caras de atrás asomaban
        // por delante de las de adelante y dejaban trazos sueltos.
        p.xyz += normalize(p.xyz) * 0.015;
        vec4 clip = projectionMatrix * p;
        vec2 dir = (projectionMatrix * vec4(normalMatrix * normal, 0.0)).xy;
        float len = length(dir);
        if (len > 1e-6) clip.xy += dir / len * width / resolution * 2.0 * clip.w;
        gl_Position = clip;
      }`,
    fragmentShader: `
      uniform vec3 tone;
      void main() {
        gl_FragColor = vec4(tone, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const ghost = new Mesh(initial.mesh.geometry, ghostMaterial);
  ghost.renderOrder = 10;
  ghost.frustumCulled = false;
  // Antes del contorno se borra la profundidad y se escribe solo la del cuerpo inicial: el contorno queda encima del
  // cuerpo actual, y adentro de la silueta del inicial lo tapa el propio inicial.
  const ghostDepthMaterial = new MeshBasicMaterial({ colorWrite: false });
  const ghostDepth = new Mesh(initial.mesh.geometry, ghostDepthMaterial);
  ghostDepth.renderOrder = 9;
  ghostDepth.frustumCulled = false;
  ghostDepth.onBeforeRender = (gl) => gl.clearDepth();
  const ghostGroup = new Group();
  ghostGroup.add(ghostDepth, ghost);
  ghostGroup.visible = false;
  current.group.add(ghostGroup);

  // Marca de estatura (al resaltar la altura): una regla vertical con topes, al costado del cuerpo.
  const markGeometry = new BoxGeometry(1, 1, 1);
  const markMaterial = new MeshBasicMaterial({ color: 0xc8f032 });
  const mark = new Group();
  const markBar = new Mesh(markGeometry, markMaterial);
  const markTop = new Mesh(markGeometry, markMaterial);
  const markFoot = new Mesh(markGeometry, markMaterial);
  mark.add(markBar, markTop, markFoot);
  mark.visible = false;
  scene.add(mark);

  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.minPolarAngle = MIN_POLAR;
  controls.maxPolarAngle = MAX_POLAR;
  controls.rotateSpeed = 0.9;
  controls.dampingFactor = 0.12; // frena en menos de un segundo: con el valor de fábrica seguía pidiendo cuadros 3 s
  // Decisión (probada en el celular emulado): OrbitControls pone touch-action: none y la página queda atrapada cuando el
  // dedo cae sobre la figura. Con pan-y el navegador se queda con los gestos verticales (la página sigue haciendo scroll)
  // y el lienzo recibe los horizontales (girar) y el pellizco (zoom). Se pierde inclinar la cámara con un dedo si el
  // gesto arranca vertical; con el mouse y el teclado se puede.
  canvas.style.touchAction = 'pan-y';
  canvas.style.cursor = 'grab';

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const darkScheme = window.matchMedia('(prefers-color-scheme: dark)');

  // --- Estado ---
  let disposed = false;
  let contextLost = false;
  let shown = false;
  let raf = 0;
  let building = false;
  let bodyDirty = true;
  let compareDirty = true;
  let layoutDirty = true;
  let paintDirty = true;
  let firstFrame = true;
  let fit = 5; // distancia que encuadra todo
  let centerY = 0.9; // altura a la que mira la cámara con el cuerpo entero en cuadro
  let centerX = 0;
  let zoneCenter: readonly [number, number] | null = null; // ver zoneXZ
  let yaw = 0; // giro de las figuras sobre su eje (la "vista")
  let anim: {
    t0: number;
    ms: number;
    from: { yaw: number; theta: number; phi: number; zoom: number };
    to: { yaw: number; theta: number; phi: number; zoom: number };
  } | null = null;
  const tint = new Color(1, 1, 1);
  const sph = new Spherical();
  const v = new Vector3();

  const invalidate = () => {
    if (!raf && !disposed) raf = requestAnimationFrame(frame);
  };

  // --- Tema: todo sale de los tokens CSS del contenedor ---
  function applyTheme() {
    const style = getComputedStyle(root);
    const background = token(style, '--background', '#f4f4f1');
    const dark = 0.2126 * background.r + 0.7152 * background.g + 0.0722 * background.b < 0.2;
    // --ring es el tono de la marca que contrasta en cada tema (oliva sobre claro, lima sobre oscuro). En claro el
    // contorno y la regla van todavía más oscuros: tienen que leerse sobre el maniquí casi blanco y sobre el fondo gris.
    const accent = token(style, '--ring', dark ? '#c8f032' : '#6b880a');
    if (!dark) accent.multiplyScalar(0.55);
    const brand = token(style, '--brand', '#c8f032');
    ghostColor.copy(accent);
    markMaterial.color.copy(accent);
    // El maniquí es más claro que el fondo de estudio en los dos temas, también del lado en sombra: en claro el fondo
    // es un gris medio, así que lleva más luz pareja y menos contraste; en oscuro, sombras más hondas.
    skin.color.set(dark ? 0xdcdfdc : 0xeef0ed);
    // En claro el lado en sombra va más levantado y el canto más brillante: el fondo es un gris medio y el borde en
    // sombra se confundía con él (el contorno no llegaba a 3:1 en dos tercios de la silueta).
    hemi.groundColor.set(dark ? 0x4d514f : 0x8c908e);
    hemi.intensity = dark ? 0.5 : 0.62;
    key.intensity = dark ? 2.9 : 2.7;
    fill.intensity = dark ? 0.4 : 0.35;
    // En claro el contraluz va más bajo: más fuerte, en brazos y piernas quedaba un filo claro separado de la silueta
    // por una banda oscura, como un contorno doble.
    rim.intensity = dark ? 1.5 : 0.95;
    rimLeft.intensity = dark ? 0.8 : 0.6;
    sheen.value.setScalar(dark ? 0.35 : 0.32);
    shadowMaterial.opacity = dark ? 0.75 : 0.5;
    haloMaterial.opacity = dark ? 0.07 : 0.2;
    // El resaltado multiplica el color del material: lleva el gris del maniquí hacia el color de marca.
    tint.setRGB(
      Math.min(1, brand.r / skin.color.r),
      Math.min(1, brand.g / skin.color.g),
      Math.min(1, brand.b / skin.color.b),
    );
    paintDirty = true;
    invalidate();
  }

  // --- Figuras ---
  function setFigure(figure: Figure, sex: BodySex, measures: BodyMeasures, shape: BodyShape = BODY_SHAPE_NEUTRAL) {
    // Van las medidas cargadas: deform() dibuja el valor posible más cercano, el mismo que dicen los avisos.
    if (figure.body && figure.body.sex === sex) {
      figure.body.deform(measures, shape);
      const geometry = figure.mesh.geometry;
      geometry.getAttribute('position').needsUpdate = true;
      geometry.getAttribute('normal').needsUpdate = true;
      geometry.getAttribute('tangent').needsUpdate = true;
      geometry.getAttribute('detail').needsUpdate = true;
      return;
    }
    // Otro sexo = otra plantilla: buffers nuevos (cambia la cantidad de vértices).
    const body = createMannequin(sex, measures, shape);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(body.positions, 3).setUsage(DynamicDrawUsage));
    geometry.setAttribute('normal', new BufferAttribute(body.normals, 3).setUsage(DynamicDrawUsage));
    // Con tangentes, three usa las del horneado (MikkTSpace) en vez de armarlas con derivadas de pantalla: sin ellas,
    // en la línea media (islas de UV espejadas) el mapa dejaba una raya de luz y sombra de la nuca al sacro.
    geometry.setAttribute('tangent', new BufferAttribute(body.tangents, 4).setUsage(DynamicDrawUsage));
    geometry.setAttribute('detail', new BufferAttribute(body.detail, 1).setUsage(DynamicDrawUsage));
    geometry.setAttribute('uv', new BufferAttribute(body.template.uv, 2));
    figure.colors = body.template.occlusion.slice();
    geometry.setAttribute('color', new BufferAttribute(figure.colors, 3, true));
    geometry.setIndex(new BufferAttribute(body.template.index, 1));
    figure.mesh.geometry.dispose();
    figure.mesh.geometry = geometry;
    figure.mesh.visible = true;
    figure.body = body;
    if (figure === initial) {
      ghost.geometry = geometry;
      ghostDepth.geometry = geometry;
    }
    paintDirty = true;
  }

  // Color por vértice = oclusión horneada, teñida con el color de marca en la zona de la medida resaltada.
  function paint(figure: Figure, zoneKey: MannequinZoneKey | null) {
    if (!figure.body) return;
    const template = figure.body.template;
    const occlusion = template.occlusion;
    const out = figure.colors;
    if (!zoneKey) out.set(occlusion);
    else {
      const zone = mannequinZone(template, zoneKey);
      const tr = tint.r - 1;
      const tg = tint.g - 1;
      const tb = tint.b - 1;
      for (let i = 0, o = 0; i < zone.length; i++, o += 3) {
        const w = (zone[i] ?? 0) * TINT;
        const ao = occlusion[o] ?? 255;
        out[o] = ao * (1 + tr * w);
        out[o + 1] = ao * (1 + tg * w);
        out[o + 2] = ao * (1 + tb * w);
      }
    }
    figure.mesh.geometry.getAttribute('color').needsUpdate = true;
  }

  function layout() {
    const cb = current.body?.bounds;
    if (!cb) return;
    const ib = props.compare ? initial.body?.bounds : undefined;
    const side = props.compare?.mode === 'side' && ib !== undefined;
    current.group.visible = true;
    initial.group.visible = side;
    ghostGroup.visible = props.compare?.mode === 'ghost' && ib !== undefined;
    // Lado a lado: inicial a la izquierda y actual a la derecha, con un aire fijo entre los dos.
    current.group.position.x = side && ib ? ib.xMax + SIDE_GAP / 2 : 0;
    initial.group.position.x = side ? -(cb.xMax + SIDE_GAP / 2) : 0;
    current.shadow.scale.set(cb.xMax * 2.3, 1, 0.55);
    if (ib) initial.shadow.scale.set(ib.xMax * 2.3, 1, 0.55);
    halo.scale.set(side ? 4.4 : 3.2, 1, 3.2);

    mark.visible = props.highlight === 'height';
    placeMark();
  }

  // La regla de estatura va pegada al cuerpo tal como se lo ve: de perfil el cuerpo es mucho más angosto que de frente.
  function placeMark() {
    const cb = current.body?.bounds;
    if (!cb) return;
    const sin = Math.sin(yaw);
    const half = Math.abs(Math.cos(yaw)) * cb.xMax + Math.max(sin * cb.zMax, sin * cb.zMin);
    const x = current.group.position.x + half + 0.06;
    markBar.position.set(x, cb.yMax / 2, 0);
    markBar.scale.set(0.009, cb.yMax, 0.009);
    markTop.position.set(x - 0.03, cb.yMax, 0);
    markTop.scale.set(0.08, 0.009, 0.009);
    markFoot.position.set(x - 0.03, 0.0045, 0);
    markFoot.scale.set(0.08, 0.009, 0.009);
  }

  // --- Cámara ---
  // Distancia desde la que entra todo (uno o dos cuerpos) y punto al que mira la cámara. No depende de hacia dónde
  // mira la figura: así el tamaño en pantalla no cambia al girarla de frente a perfil.
  function reframe() {
    const cb = current.body?.bounds;
    if (!cb) return;
    const ib = props.compare ? initial.body?.bounds : undefined;
    const side = props.compare?.mode === 'side' && ib !== undefined;
    let minX = current.group.position.x - cb.xMax;
    let maxX = current.group.position.x + cb.xMax;
    // Con la altura en edición la cámara tiene una escala fija. Si sigue la coronilla, 160 y 215 cm se ven iguales.
    let top = props.highlight === 'height' ? BODY_LIMITS.height.max / 100 : Math.max(cb.yMax, MIN_FRAME);
    let depth = cb.xMax;
    if (ib) {
      minX = Math.min(minX, initial.group.position.x - ib.xMax);
      maxX = Math.max(maxX, initial.group.position.x + ib.xMax);
      top = Math.max(top, ib.yMax);
      depth = Math.max(depth, ib.xMax);
    }
    if (side) top += TAG_HEADROOM;
    const halfW = (maxX - minX) / 2 + MARGIN_X;
    const halfH = top / 2;
    const tv = Math.tan((FOV * Math.PI) / 360);
    const th = tv * camera.aspect;
    // Distancia para que entre el alto (pies y cabeza, que casi no tienen fondo) y el ancho (con el fondo de los
    // brazos cuando la figura está de perfil), más un 7 % de aire.
    const pose = cameraPose();
    fit = Math.max(halfH / tv + 0.16, halfW / th + depth * 0.5) * 1.07;
    centerY = halfH;
    centerX = (minX + maxX) / 2;
    controls.target.set(centerX, halfH, 0);
    controls.minDistance = fit * MIN_ZOOM;
    controls.maxDistance = fit;
    if (!anim) placeCamera(pose.theta, pose.phi, pose.zoom);
  }

  function cameraPose() {
    sph.setFromVector3(v.copy(camera.position).sub(controls.target));
    return { theta: sph.theta, phi: sph.phi, zoom: Math.min(1, Math.max(MIN_ZOOM, sph.radius / fit)) };
  }

  // Centro (x, z) de la zona resaltada en la figura actual, sin girar; null = el eje del cuerpo.
  function zoneXZ(): readonly [number, number] | null {
    const body = current.body;
    const key = props.highlight;
    if (!body || !key || key === 'height' || key === 'weight') return null;
    if (zoneCenter) return zoneCenter;
    const w = mannequinZone(body.template, key);
    const p = body.positions;
    let sx = 0;
    let sz = 0;
    let sw = 0;
    for (let i = 0; i < w.length; i++) {
      const wi = w[i] ?? 0;
      if (wi < 0.3) continue;
      sx += wi * (p[3 * i] ?? 0);
      sz += wi * (p[3 * i + 2] ?? 0);
      sw += wi;
    }
    zoneCenter = sw > 0 ? [sx / sw, sz / sw] : [0, 0];
    return zoneCenter;
  }

  // Punto al que mira la cámara según el zoom: con el cuerpo entero, el centro; al acercar, la zona resaltada (su
  // altura, y su centro ya girado con la figura: de perfil, el busto o los glúteos quedaban corridos a un costado).
  function aimAt(zoom: number, out: Vector3) {
    const top = current.body?.bounds.yMax ?? 2 * centerY;
    const focus = (props.highlight ? FOCUS[props.highlight] : FOCUS_DEFAULT) * top;
    const k = (1 - zoom) / (1 - MIN_ZOOM);
    const s = k * k * (3 - 2 * k);
    const xz = props.compare?.mode === 'side' ? null : zoneXZ();
    const gx = current.group.position.x;
    const cx = xz ? gx + xz[0] * Math.cos(yaw) + xz[1] * Math.sin(yaw) : centerX;
    const cz = xz ? -xz[0] * Math.sin(yaw) + xz[1] * Math.cos(yaw) : 0;
    return out.set(centerX + (cx - centerX) * s, centerY + (focus - centerY) * s, cz * s);
  }

  function placeCamera(theta: number, phi: number, zoom: number) {
    aimAt(zoom, controls.target);
    camera.position.setFromSphericalCoords(zoom * fit, phi, theta).add(controls.target);
    camera.lookAt(controls.target);
  }

  // Después de que OrbitControls movió la cámara (rueda, pellizco): mueve cámara y punto de mira juntos, sin cambiar
  // el ángulo ni la distancia.
  function aim() {
    const d = aimAt(cameraPose().zoom, v).sub(controls.target);
    if (d.lengthSq() < 1e-10) return;
    controls.target.add(d);
    camera.position.add(d);
  }

  function setYaw(value: number) {
    yaw = value;
    current.group.rotation.y = value;
    initial.group.rotation.y = value;
    placeMark();
  }

  // Ir a una vista: las figuras giran sobre su eje (así lado a lado se ven las dos también de perfil) y la cámara
  // vuelve al frente y al encuadre completo.
  function goToView(view: BodyView, animate: boolean) {
    // Vacía la inercia del último arrastre antes de fijar el nuevo ángulo.
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = !reducedMotion.matches;
    const target = (-VIEW_ANGLE[view] * Math.PI) / 180;
    const from = { yaw, ...cameraPose() };
    // Por el camino más corto.
    const turn = Math.atan2(Math.sin(target - yaw), Math.cos(target - yaw));
    const to = { yaw: yaw + turn, theta: 0, phi: PHI0, zoom: 1 };
    anim = { t0: performance.now(), ms: animate && !reducedMotion.matches ? VIEW_MS : 0, from, to };
    invalidate();
  }

  // Con una zona resaltada (no la altura ni el peso, que son de todo el cuerpo) la cámara se acerca a ella; al soltarla
  // vuelve al cuerpo entero. Las partes de ZONE_TURN, además, giran hacia donde se notan: de frente, el resaltado de los
  // glúteos quedaba detrás del cuerpo y el cambio no se veía. Al soltarlas vuelve a la vista que eligió la persona.
  function zoomToZone(key: MannequinZoneKey | null, prevKey: MannequinZoneKey | null) {
    // Las piernas, menos: con el mismo acercamiento quedaban afuera las pantorrillas, que también cambian.
    const zoom =
      !key || key === 'height' || key === 'weight' || props.compare?.mode === 'side'
        ? 1
        : key === 'legs'
          ? 0.8
          : ZONE_ZOOM;
    const from = { yaw, ...cameraPose() };
    // Si venía girando hacia una vista (tocó "Perfil" y enseguida un control), el giro llega igual a su destino: si
    // no, la figura quedaba de frente o a medio girar con "Perfil" marcado.
    const to = anim ? { ...anim.to, zoom } : { ...from, zoom };
    const turn = key ? ZONE_TURN[key] : undefined;
    const angle =
      turn && !turn.keep.includes(props.view)
        ? turn.angle
        : prevKey && ZONE_TURN[prevKey]
          ? VIEW_ANGLE[props.view]
          : null;
    if (angle !== null) {
      const target = (-angle * Math.PI) / 180;
      to.yaw = from.yaw + Math.atan2(Math.sin(target - from.yaw), Math.cos(target - from.yaw));
      to.theta = 0;
    }
    anim = { t0: performance.now(), ms: reducedMotion.matches ? 0 : VIEW_MS, from, to };
    zoneCenter = null;
    invalidate();
  }

  function stepAnimation(now: number): boolean {
    if (!anim) return false;
    const t = anim.ms > 0 ? Math.min(1, (now - anim.t0) / anim.ms) : 1;
    const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // entra y sale suave
    const { from, to } = anim;
    setYaw(from.yaw + (to.yaw - from.yaw) * k);
    placeCamera(
      from.theta + (to.theta - from.theta) * k,
      from.phi + (to.phi - from.phi) * k,
      from.zoom + (to.zoom - from.zoom) * k,
    );
    if (t < 1) return true;
    anim = null;
    return false;
  }

  // Si la persona agarra la figura en plena transición, la vista termina de golpe y manda su gesto.
  function finishAnimation() {
    if (!anim) return;
    setYaw(anim.to.yaw);
    anim = null;
  }

  // --- Rótulos "Inicial" y "Actual" (HTML): cada uno sobre la cabeza de su cuerpo ---
  function placeTags() {
    const cb = current.body?.bounds;
    const ib = initial.body?.bounds;
    const side = props.compare?.mode === 'side' && cb !== undefined && ib !== undefined;
    tags.initial.hidden = !side;
    tags.current.hidden = !side;
    if (!side) return;
    const width = host.clientWidth;
    const height = host.clientHeight;
    for (const [tag, figure, bounds] of [
      [tags.initial, initial, ib],
      [tags.current, current, cb],
    ] as const) {
      v.set(figure.group.position.x, bounds.yMax + 0.05, 0).project(camera);
      tag.style.left = `${((v.x + 1) / 2) * width}px`;
      tag.style.top = `${((1 - v.y) / 2) * height}px`;
    }
  }

  // --- Un cuadro. Se dibuja solo cuando algo cambió: con el cuerpo quieto no se gasta batería. ---
  function frame(now: number) {
    raf = 0;
    if (disposed || contextLost) return;
    try {
      if (bodyDirty || compareDirty) {
        // La plantilla de un sexo se baja (1,1 MB) y se arma (~150 ms de cuentas en una PC, 4 a 6 veces más en un celular)
        // en tandas cortas, fuera de este cuadro, para que la pantalla siga respondiendo mientras tanto. El mapa de
        // normales se baja a la par.
        if (!hasMannequinTemplate(props.sex) || mapSex !== props.sex) {
          if (shown && current.body?.sex !== props.sex) {
            // Se eligió el otro sexo y su modelo todavía no está: no queda en pantalla la figura anterior con el
            // rótulo nuevo (en la Admin, "Masculino" marcado y un cuerpo de mujer durante varios segundos).
            shown = false;
            current.group.visible = false;
            initial.group.visible = false;
            renderer.render(scene, camera);
            tags.initial.hidden = true;
            tags.current.hidden = true;
            options.onLoading(null);
          }
          if (!building) {
            building = true;
            const sex = props.sex;
            const progress = (fraction: number) => {
              if (!disposed && !shown && sex === props.sex) options.onLoading(fraction < 1 ? fraction : null);
            };
            Promise.all([loadMannequinTemplate(sex, progress), loadNormalMap(sex)]).then(
              ([, map]) => {
                building = false;
                bodyDirty = true; // vuelve a pasar por el chequeo de arriba, aunque nada más haya cambiado
                // Si mientras bajaba se eligió el otro sexo, el mapa de este no se pone: las UV de los dos cuerpos son
                // distintas y la figura quedaba llena de relieve que no es suyo.
                if (sex === props.sex) {
                  // Un material para las dos figuras (siempre del mismo sexo): cambia el mapa, no el programa, salvo
                  // la primera vez o si el mapa no llegó.
                  if (!skin.normalMap !== !map) skin.needsUpdate = true;
                  skin.normalMap = map;
                  mapSex = sex;
                }
                invalidate();
              },
              (error: unknown) => {
                building = false;
                if (!disposed) options.onFail(error);
              },
            );
          }
          return;
        }
        const sexChanged = current.body?.sex !== props.sex;
        if (bodyDirty || sexChanged) setFigure(current, props.sex, props.measures, props.shape);
        if (props.compare && (compareDirty || sexChanged || !initial.body)) {
          setFigure(initial, props.sex, props.compare.measures, props.compare.shape);
        }
        bodyDirty = false;
        compareDirty = false;
        layoutDirty = true;
        zoneCenter = null;
      }
      if (!current.body) return;
      if (layoutDirty) {
        layoutDirty = false;
        layout();
        reframe();
        if (firstFrame) {
          firstFrame = false;
          setYaw((-VIEW_ANGLE[props.view] * Math.PI) / 180);
          placeCamera(0, PHI0, 1);
        }
      }
      if (paintDirty) {
        paintDirty = false;
        paint(current, props.highlight);
        paint(initial, null);
      }
      const animating = stepAnimation(now);
      const moving = controls.update(); // true mientras el amortiguado todavía mueve la cámara
      // Girar los cuerpos en su lugar mantiene la comparación de perfil sin que uno tape al otro.
      const pose = cameraPose();
      if (Math.abs(pose.theta) > 1e-7) {
        setYaw(yaw - pose.theta);
        placeCamera(0, pose.phi, pose.zoom);
      }
      aim();
      renderer.render(scene, camera);
      placeTags();
      if (!shown) {
        shown = true;
        options.onReady();
      }
      if (animating || moving) invalidate();
    } catch (error) {
      options.onFail(error);
    }
  }

  function resize() {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return; // oculto (pestaña en segundo plano, display: none): no hay nada que dibujar
    const ratio = Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio || 1);
    renderer.setPixelRatio(ratio);
    ghostMaterial.uniforms.width!.value = OUTLINE_PX * ratio;
    renderer.setSize(width, height, false);
    ghostMaterial.uniforms.resolution!.value = [canvas.width, canvas.height];
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    reframe();
    // setSize vacía el lienzo: si ya había figura se redibuja acá mismo, sin esperar al próximo cuadro (si no, al
    // arrastrar el borde de la ventana la figura parpadeaba).
    if (shown && !contextLost) {
      cancelAnimationFrame(raf);
      frame(performance.now());
    } else invalidate();
  }

  // --- Eventos ---
  const onStart = () => {
    finishAnimation();
    canvas.style.cursor = 'grabbing';
  };
  const onEnd = () => {
    canvas.style.cursor = 'grab';
  };
  // Suelta lo que three subió a la placa (buffers, programas, texturas). Los objetos siguen sirviendo: se vuelven a
  // subir solos en el próximo cuadro.
  const releaseGpu = () => {
    current.mesh.geometry.dispose();
    initial.mesh.geometry.dispose();
    floorGeometry.dispose();
    markGeometry.dispose();
    for (const material of [skin, shadowMaterial, haloMaterial, ghostMaterial, ghostDepthMaterial, markMaterial]) {
      material.dispose();
    }
    blob.dispose();
    skin.normalMap?.dispose();
  };
  const onLost = (event: Event) => {
    event.preventDefault(); // sin esto el navegador no devuelve el contexto
    contextLost = true;
    // Lo subido murió con el contexto: se suelta ahora, así three no intenta borrarlo después en el contexto nuevo.
    releaseGpu();
    options.onContextLost(true);
  };
  const onRestored = () => {
    contextLost = false;
    options.onContextLost(false);
    invalidate();
  };
  // Decisión: la rueda hace zoom solo si la figura tiene el foco (se la tocó o se llegó con Tab), o con Ctrl (pellizco
  // del trackpad). Si no, o si el zoom ya está en el tope, el evento no llega a OrbitControls y la página sigue de largo.
  const onWheel = (event: WheelEvent) => {
    const engaged = event.ctrlKey || document.activeElement === root;
    const zoom = cameraPose().zoom;
    const atLimit = event.deltaY < 0 ? zoom <= MIN_ZOOM + 1e-3 : zoom >= 1 - 1e-3;
    if (!engaged || atLimit) event.stopPropagation();
  };
  // Si el navegador interpreta el giro como desplazamiento con inercia, consume el primer toque en los botones.
  let origin: Touch | undefined;
  const onTouchStart = (event: TouchEvent) => {
    origin = event.touches.length === 1 ? event.touches[0] : undefined;
  };
  const onTouchMove = (event: TouchEvent) => {
    const finger = event.touches[0];
    if (!origin || !finger || !event.cancelable) return;
    if (Math.abs(finger.clientX - origin.clientX) > Math.abs(finger.clientY - origin.clientY)) event.preventDefault();
  };
  canvas.addEventListener('touchstart', onTouchStart, { passive: true });
  canvas.addEventListener('touchmove', onTouchMove, { passive: false });
  controls.addEventListener('change', invalidate);
  controls.addEventListener('start', onStart);
  controls.addEventListener('end', onEnd);
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  root.addEventListener('wheel', onWheel, { capture: true, passive: true });
  const applyMotion = () => {
    controls.enableDamping = !reducedMotion.matches;
  };
  applyMotion();
  reducedMotion.addEventListener('change', applyMotion);
  // El tema cambia con la clase de <html> (.dark / .light) o, en automático, con el del sistema.
  darkScheme.addEventListener('change', applyTheme);
  const themeObserver = new MutationObserver(applyTheme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);

  applyTheme();
  resize();
  invalidate();

  return {
    update(next) {
      const prev = props;
      props = next;
      if (next.sex !== prev.sex || !sameMeasures(next.measures, prev.measures) || !sameShape(next.shape, prev.shape)) {
        bodyDirty = true;
      }
      if (
        next.sex !== prev.sex ||
        next.compare?.mode !== prev.compare?.mode ||
        (next.compare &&
          (!prev.compare ||
            !sameMeasures(next.compare.measures, prev.compare.measures) ||
            !sameShape(next.compare.shape, prev.compare.shape)))
      ) {
        compareDirty = true;
      }
      if (next.highlight !== prev.highlight) {
        paintDirty = true;
        layoutDirty = true; // aparece o se va la marca de estatura
        if (!firstFrame) zoomToZone(next.highlight, prev.highlight);
      }
      if (
        !firstFrame &&
        (next.view !== prev.view || next.compare?.mode !== prev.compare?.mode || next.sex !== prev.sex)
      )
        goToView(next.view, true);
      if (bodyDirty || compareDirty || layoutDirty || paintDirty) invalidate();
    },
    resetView() {
      goToView(props.view, true);
    },
    nudge(dTheta, dPhi, zoomFactor) {
      if (!current.body) return;
      finishAnimation();
      const pose = cameraPose();
      placeCamera(
        pose.theta + dTheta,
        Math.min(MAX_POLAR, Math.max(MIN_POLAR, pose.phi + dPhi)),
        Math.min(1, Math.max(MIN_ZOOM, pose.zoom * zoomFactor)),
      );
      invalidate();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      themeObserver.disconnect();
      darkScheme.removeEventListener('change', applyTheme);
      reducedMotion.removeEventListener('change', applyMotion);
      root.removeEventListener('wheel', onWheel, { capture: true });
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      controls.dispose();
      releaseGpu();
      for (const map of Object.values(normalMaps)) void map.then((texture) => texture?.dispose());
      // Primero dispose (three suelta sus oyentes del lienzo) y después se entrega el contexto: no queda ninguno vivo.
      renderer.dispose();
      // Con el contexto ya perdido no hay nada que entregar (y three avisaría en la consola que no puede).
      if (!context.isContextLost()) renderer.forceContextLoss();
      canvas.remove();
    },
  };
}

/** Mancha radial blanca que se desvanece hacia el borde: sirve de sombra de contacto (en negro) y de halo. Generada por código. */
function radialTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (context) {
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.55, 'rgba(255,255,255,0.45)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  }
  return new CanvasTexture(canvas);
}
