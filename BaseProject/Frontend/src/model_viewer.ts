/*
 * visor de la ciudad: dibuja el mapa 2026 con los modelos 3d y los autos, ambulancias y semaforos del servidor de mesa
 *
 * - calles: un plano con la textura que arma street_floor, con rayas segun el sentido de cada celda
 * - edificios: modelos de kenney city kit commercial y low-poly-building, uno por celda, y un oxxo junto a cada destino
 * - semaforos: stoplight_1, su mica verde o roja se enciende segun su estado
 * - autos: car-2024-301 con 4 ruedas que giran con matrices, se mueven entre las celdas que manda el servidor
 * - ambulancia: modelo ambulance con una torreta roja y azul que parpadea
 * - iluminacion phong de noche: luz ambiental baja, y cada semaforo y cada torreta de ambulancia es una luz puntual con atenuacion
 */

'use strict';

import GUI from 'lil-gui';
import * as twgl from 'twgl-base.js';
import { M4, V3, type Mat4 } from '../libs/3d-lib';
import { Scene } from '../libs/scene_multi_shader.js';
import { type Color } from '../libs/color.ts';
import { Camera3D } from '../libs/camera3d.ts';
import { Light3D } from '../libs/light3d.ts';
import { ObjLoader, type ObjArrays } from '../libs/obj_loader.ts';
import { agent_server_uri, initAgentsModel } from '../libs/api_connection.ts';

import vsPhongGLSL from '../assets/shaders/vs_multi_lights_attenuation.glsl?raw';
import fsPhongGLSL from '../assets/shaders/fs_multi_lights_attenuation.glsl?raw';
import vsFlatGLSL from '../assets/shaders/vs_flat.glsl?raw';
import fsFlatGLSL from '../assets/shaders/fs_flat.glsl?raw';

import mapString from '../assets/maps/2026_base.txt?raw';
import carObj from '../assets/models/car-2024-301.obj?raw';
import carMtl from '../assets/models/car-2024-301.mtl?raw';
import ambulanceObj from '../assets/models/ambulance.obj?raw';
import ambulanceMtl from '../assets/models/ambulance.mtl?raw';
import lowPolyBuildingObj from '../assets/models/low-poly-building.obj?raw';
import lowPolyBuildingMtl from '../assets/models/low-poly-building.mtl?raw';
import oxxoObj from '../assets/models/oxxo.obj?raw';
import oxxoMtl from '../assets/models/oxxo.mtl?raw';
import wheelObj from '../assets/models/wheel.obj?raw';
import stoplightObj from '../assets/models/stoplight_1.obj?raw';
import stoplightMtl from '../assets/models/stoplight_1.mtl?raw';
import streetAtlasUrl from '../assets/models/Textures/street_atlas.png';
import cubeObj from '../assets/models/cube_normals.obj?raw';
import sphereObj from '../assets/models/sphere_flat.obj?raw';
import { buildFloorTexture, floorArrays } from './street_floor.ts';
import vsTextureGLSL from '../assets/shaders/vs_multi_lights_texture.glsl?raw';
import fsTextureGLSL from '../assets/shaders/fs_multi_lights_texture.glsl?raw';
import cityTextureUrl from '../assets/models/commercial/Textures/colormap.png';
import buildingA from '../assets/models/commercial/building-a.obj?raw';
import buildingB from '../assets/models/commercial/building-b.obj?raw';
import buildingC from '../assets/models/commercial/building-c.obj?raw';
import buildingD from '../assets/models/commercial/building-d.obj?raw';
import buildingF from '../assets/models/commercial/building-f.obj?raw';
import buildingG from '../assets/models/commercial/building-g.obj?raw';
import buildingH from '../assets/models/commercial/building-h.obj?raw';
import skyscraperA from '../assets/models/commercial/building-skyscraper-a.obj?raw';
import skyscraperB from '../assets/models/commercial/building-skyscraper-b.obj?raw';
import skyscraperE from '../assets/models/commercial/building-skyscraper-e.obj?raw';

type Vec2 = [number, number];

// sentido de cada simbolo del mapa, el eje y de mesa es el eje z en 3d
const DIRS: Record<string, Vec2> = { '>': [1, 0], '<': [-1, 0], '^': [0, 1], 'v': [0, -1] };

// escala para que el auto mida 0.8 de largo
const CAR_SCALE = 0.8 / 9.36;
// centros de las ruedas dentro del modelo del auto
const WHEELS: [number, number, number][] = [
    [-2.95, 0.7, 2.2], [-2.95, 0.7, -2.2], [3.05, 0.7, 2.2], [3.05, 0.7, -2.2],
];
const WHEEL_SCALE = 0.7;

// modelos de edificio que se reparten por el mapa
// los de kenney toman su color de la textura, low-poly-building de su material
const BUILDINGS: { obj: string; mtl?: string }[] = [
    ...[buildingA, buildingB, buildingC, buildingD, buildingF, buildingG, buildingH,
        skyscraperA, skyscraperB, skyscraperE].map(obj => ({ obj })),
    { obj: lowPolyBuildingObj, mtl: lowPolyBuildingMtl },
];
// ancho maximo de un edificio dentro de su celda
const BUILDING_SIZE = 0.95;

const RED: Color = [0.95, 0.1, 0.1, 1];
const BLUE: Color = [0.1, 0.3, 1, 1];

// colores de carroceria de los autos de muestra
const CAR_COLORS = ['0.8 0.04 0.09', '0.1 0.3 0.85', '0.1 0.6 0.25', '0.95 0.75 0.1',
    '0.95 0.95 0.95', '0.95 0.45 0.05', '0.5 0.15 0.7'];

const WHITE: Color = [1, 1, 1, 1];
// cielo transparente: con alfa 0 el canvas no pinta fondo y se ve la imagen de estrellas que pone el css
const SKY: Color = [0, 0, 0, 0];
const DESTINATION: Color = [0.08, 0.3, 0.14, 1];

// escala del semaforo y de sus micas sobre su propio centro para que se vean de lejos
const STOPLIGHT_SCALE = 0.8;
const LENS_SCALE = 1.5;
// una mica apagada conserva esta parte de su color
const LENS_OFF = 0.2;
// en el modelo las micas quedan dentro de la caja, que va de z -0.046 a 0.132,
// asi que se dibujan al frente de la visera y tambien en la parte de atras
const LENS_FRONT_Z = 0.14;
// la luz puntual del semaforo queda delante de las micas, en coordenadas del modelo
const LENS_LIGHT_Z = 0.45;
const LENS_BACK_Z = -0.06;

// posicion de las luces de la torreta sobre el techo
const SIRENS: [number, number, number][] = [[1.2, 5.05, 1.9], [1.2, 5.05, -1.9]];
// maximo de ambulancias del slider, cada una tiene 2 luces puntuales
const MAX_AMBULANCES = 4;

// multiplica las matrices de izquierda a derecha
function world(...mats: Mat4[]): Mat4 {
    return mats.reduce((acc, m) => M4.multiply(acc, m));
}

// angulo en y para que el modelo apunte en la direccion dx, dz
function yaw(d: Vec2): number {
    return Math.atan2(-d[1], d[0]);
}

// angulo que va de a hacia b por el lado mas corto, u va de 0 a 1
function lerpAngle(a: number, b: number, u: number): number {
    return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * u;
}

function loadModel(obj: string, mtl?: string): ObjArrays {
    const loader = new ObjLoader();
    if (mtl) loader.loadMtl(mtl);
    return loader.loadObj(obj);
}

// carga una imagen y regresa sus pixeles
async function loadPixels(url: string): Promise<ImageData> {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, img.width, img.height);
}

// el mismo color rgb para todos los vertices
function solidColors(arrays: ObjArrays, rgb: number[]): number[] {
    return Array.from({ length: arrays.a_color.data.length / 4 }, () => rgb).flat();
}

// color rgb de cada vertice tomado de la textura en sus coordenadas
function textureColors(arrays: ObjArrays, px: ImageData): number[] {
    const t = arrays.a_texCoord.data, out: number[] = [];
    for (let i = 0; i < t.length / 2; i++) {
        const u = t[2 * i] - Math.floor(t[2 * i]);
        const v = t[2 * i + 1] - Math.floor(t[2 * i + 1]);
        const x = Math.min(px.width - 1, Math.floor(u * px.width));
        const y = Math.min(px.height - 1, Math.floor((1 - v) * px.height));
        const k = (y * px.width + x) * 4;
        out.push(px.data[k] / 255, px.data[k + 1] / 255, px.data[k + 2] / 255);
    }
    return out;
}

// copia del modelo con un color rgb por vertice, el shader phong lo usa como material
function withColors(arrays: ObjArrays, rgb: number[]): ObjArrays {
    const c: number[] = [];
    for (let i = 0; i < rgb.length / 3; i++) c.push(rgb[3 * i], rgb[3 * i + 1], rgb[3 * i + 2], 1);
    return { ...arrays, a_color: { numComponents: 4, data: c } };
}

// color kd de un material del archivo mtl
function mtlColor(mtl: string, name: string): number[] {
    const m = mtl.match(new RegExp(`newmtl ${name}[\\s\\S]*?\\nKd ([^\\n]*)`));
    return m![1].trim().split(/\s+/).map(Number);
}

// copia del modelo solo con los triangulos cuyo material tiene el color kd
function trianglesWithColor(arrays: ObjArrays, kd: number[]): ObjArrays {
    const c = arrays.a_color.data;
    const out = Object.fromEntries(Object.entries(arrays).map(([k, a]) =>
        [k, { numComponents: a.numComponents, data: [] as number[] }])) as unknown as ObjArrays;
    for (let t = 0; t < c.length / 4; t += 3) {
        if (!kd.every((v, j) => Math.abs(c[4 * t + j] - v) < 1e-4)) continue;
        for (const [k, a] of Object.entries(arrays)) {
            const n = a.numComponents;
            (out as any)[k].data.push(...a.data.slice(t * n, (t + 3) * n));
        }
    }
    return out;
}

// aplica una matriz de mundo a un punto
function transformPoint(m: Mat4, p: number[]): number[] {
    return [0, 1, 2].map(i => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]);
}

// centro de los vertices de un modelo
function center(arrays: ObjArrays): number[] {
    const p = arrays.a_position.data, s = [0, 0, 0];
    for (let i = 0; i < p.length; i++) s[i % 3] += p[i];
    return s.map(v => v / (p.length / 3));
}

// ancho de la base de un modelo en x y en z
function baseSize(arrays: ObjArrays): number {
    const p = arrays.a_position.data;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
        minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]);
        minZ = Math.min(minZ, p[i + 2]); maxZ = Math.max(maxZ, p[i + 2]);
    }
    return Math.max(maxX - minX, maxZ - minZ);
}

// world es la matriz del semaforo
interface Light { x: number; z: number; dir: Vec2; green: boolean; world: Mat4; light: Light3D; }
// mica del semaforo: nombre del objeto, color encendido y centro en el modelo
interface Lens { name: string; color: Color; center: number[]; }
// vehiculo del servidor: va de la celda from a la celda to durante un step, girando de yawFrom a yawTo
// last es donde se dibujo en el cuadro anterior, para girar las ruedas segun lo que avanzo
// color es el indice del color de su carroceria
interface Car { from: Vec2; to: Vec2; yawFrom: number; yawTo: number; spin: number; ambulance: boolean; color: number; last?: Vec2; }

class ModelViewerScene extends Scene {
    settings = {
        lightStepMs: 500, paused: false,
        // maximo de ambulancias que el servidor deja entrar, de 0 a 4
        ambulances: 2,
        // luz ambiental de noche, con el nombre de 06_light_textures del profesor
        ambientColor: [0.12, 0.12, 0.18, 1.0],
        // fuerza de la luz de los semaforos y de las torretas
        stoplightIntensity: 1.5,
        sirenIntensity: 1.5,
        // atenuacion 1 / (constant + linear d + quadratic d^2)
        constant: 1.0,
        linear: 0.7,
        quadratic: 1.8,
    };
    camera: Camera3D;
    // objetos fijos con su matriz de mundo y la matriz para sus normales
    statics: { name: string; world: Mat4; normal?: Mat4; flat?: boolean }[] = [];
    // micas verde, ambar y roja del semaforo
    lenses: Record<'green' | 'amber' | 'red', Lens>;
    roads = new Map<string, Vec2>();  // "x,z" -> sentido
    signals: Light[] = [];
    // semaforo de cada celda "x,z"
    lightAt = new Map<string, Light>();
    // vehiculos por id del agente de mesa
    cars = new Map<string, Car>();
    // dos luces de torreta por cada ambulancia posible
    sirenLamps: Light3D[][] = [];
    // contadores de autos que manda el servidor
    counters = { autosGenerados: 0, autosLlegados: 0, autosCirculando: 0 };
    // escala de cada modelo de edificio para que quepa en su celda
    buildingScale: number[] = [];
    oxxoScale = 1;
    // ms desde la ultima respuesta del servidor y si hay una peticion en curso
    stepClock = 0;
    floorTexture!: WebGLTexture;
    waiting = false;
    time = 0;

    constructor(gl: WebGL2RenderingContext, streetAtlas: HTMLImageElement, cityPixels: ImageData) {
        super(gl, {
            phong: { vs: vsPhongGLSL, fs: fsPhongGLSL },
            ground: { vs: vsTextureGLSL, fs: fsTextureGLSL },
            flat: { vs: vsFlatGLSL, fs: fsFlatGLSL },
        });

        const white = WHITE;
        // declaracion de ia: se uso ia para verificar que cada modelo obj y mtl carga y se ve bien en la escena
        // y para optimizar su carga: los colores de textura se guardan en los vertices al cargar,
        // el semaforo se separa por material y las matrices de normales de los objetos fijos se calculan una vez
        // un modelo de auto por color, cambiando solo el color de la carroceria
        const cars = CAR_COLORS.map(kd =>
            loadModel(carObj, carMtl.replace(/(newmtl CarBodyMat[\s\S]*?\nKd )[^\n]*/, (_, head) => head + kd)));
        const ambulance = loadModel(ambulanceObj, ambulanceMtl);
        const wheel = loadModel(wheelObj);
        const stoplight = loadModel(stoplightObj, stoplightMtl);
        const buildings = BUILDINGS.map(b => loadModel(b.obj, b.mtl));
        this.buildingScale = buildings.map(b => BUILDING_SIZE / baseSize(b));
        const oxxo = loadModel(oxxoObj, oxxoMtl);
        this.oxxoScale = BUILDING_SIZE / baseSize(oxxo);

        // los modelos con textura toman el color de la textura en cada vertice
        cars.forEach((c, i) => this.addObject(`car${i}`, 'phong', c, white));
        this.addObject('ambulance', 'phong', ambulance, white);
        this.addObject('wheel', 'phong', withColors(wheel, solidColors(wheel, [0.12, 0.12, 0.12])), white);
        buildings.forEach((b, i) => {
            const arrays = BUILDINGS[i].mtl ? b : withColors(b, textureColors(b, cityPixels));
            this.addObject(`building${i}`, 'phong', arrays, white);
        });
        this.addObject('oxxo', 'phong', oxxo, white);

        // el semaforo se separa por material: el cuerpo usa phong y cada mica el shader plano
        this.addObject('stoplight', 'phong', trianglesWithColor(stoplight, mtlColor(stoplightMtl, 'StopLightMat')), white);
        const lens = (name: string, mat: string): Lens => {
            const arrays = trianglesWithColor(stoplight, mtlColor(stoplightMtl, mat));
            this.addObject(name, 'flat', arrays, white);
            // color del material llevado a brillo maximo para que la mica encendida resalte
            const kd = mtlColor(stoplightMtl, mat), m = Math.max(...kd);
            return { name, color: [...kd.map(v => v / m), 1] as Color, center: center(arrays) };
        };
        this.lenses = {
            green: lens('lensGreen', 'GreenLightMat'),
            amber: lens('lensAmber', 'AmberLightMat'),
            red: lens('lensRed', 'RedLightMat'),
        };
        this.addObject('sphere', 'flat', loadModel(sphereObj), white);
        this.addObject('destination', 'flat', loadModel(cubeObj), white);

        const { width, height } = this.loadMap(mapString);

        // el piso es un solo plano con la textura de la calle armada segun el mapa
        const mapLines = mapString.split('\n').map(l => l.trim()).filter(l => l !== '');
        this.floorTexture = twgl.createTexture(gl, {
            src: buildFloorTexture(mapLines, streetAtlas),
            min: gl.LINEAR_MIPMAP_LINEAR, mag: gl.LINEAR, wrap: gl.CLAMP_TO_EDGE, auto: true,
        });
        this.addObject('floor', 'ground', floorArrays(width, height), white);

        this.camera = new Camera3D(0, 45, 0.5, 0.9, [0, 0, 10], [width / 2, 0, height / 2]);
        this.camera.setupControls();
    }

    key(x: number, z: number): string { return `${x},${z}`; }

    // lee el mapa y crea los objetos fijos, los semaforos, los autos y la ambulancia
    loadMap(text: string): { width: number; height: number } {
        const lines = text.split('\n').map(l => l.trim()).filter(l => l !== '');
        const height = lines.length, width = lines[0].length;
        const lightCells: { x: number; z: number; ch: string }[] = [];
        const buildingCells: Vec2[] = [];
        const destinationCells: Vec2[] = [];

        lines.forEach((row, r) => {
            [...row].forEach((ch, c) => {
                // la primera fila del archivo es la de arriba
                const x = c, z = height - r - 1;
                if (ch in DIRS) {
                    this.roads.set(this.key(x, z), DIRS[ch]);
                } else if (ch === 'S' || ch === 's') {
                    lightCells.push({ x, z, ch });
                } else if (ch === '#') {
                    buildingCells.push([x, z]);
                } else if (ch === 'D') {
                    destinationCells.push([x, z]);
                    this.statics.push({ name: 'destination', flat: true, world: world(
                        M4.translation(V3.create(x, 0.1, z)),
                        M4.scale(V3.create(0.35, 0.1, 0.35))) });
                }
            });
        });

        // cada semaforo toma el sentido de la calle que entra a el
        for (const { x, z, ch } of lightCells) {
            const dir = Object.values(DIRS).find(d => {
                const prev = this.roads.get(this.key(x - d[0], z - d[1]));
                return prev !== undefined && prev[0] === d[0] && prev[1] === d[1];
            });
            if (!dir) continue;
            this.roads.set(this.key(x, z), dir);
            // las micas miran hacia los autos que llegan
            const w = world(
                M4.translation(V3.create(x, 0, z)),
                M4.rotationY(yaw(dir) - Math.PI / 2),
                M4.scale(V3.create(STOPLIGHT_SCALE, STOPLIGHT_SCALE, STOPLIGHT_SCALE)));
            // el estado lo manda el servidor, s empieza en verde y S en rojo
            // luz puntual delante de las micas, su color cambia con el estado del semaforo
            const c = this.lenses.amber.center;
            const lamp = new Light3D(this.signals.length, transformPoint(w, [c[0], c[1], LENS_LIGHT_Z]), WHITE, WHITE, WHITE);
            this.addLight(`stoplight${this.signals.length}`, lamp);
            const light: Light = { x, z, dir, green: ch === 's', world: w, light: lamp };
            this.signals.push(light);
            this.lightAt.set(this.key(x, z), light);
            this.statics.push({ name: 'stoplight', world: w });
        }

        // un oxxo junto a cada destino: la primera celda de edificio vecina que no tenga otro oxxo,
        // primero las de los lados y despues las diagonales, prefiriendo las que dan a una calle
        const isBuilding = new Set(buildingCells.map(c => this.key(...c)));
        const oxxoCells = new Set<string>();
        const near: Vec2[] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
        const facesRoad = (x: number, z: number) => Object.values(DIRS).some(d => this.roads.has(this.key(x + d[0], z + d[1])));
        for (const [x, z] of destinationCells) {
            const free = near.map(([dx, dz]) => [x + dx, z + dz] as Vec2)
                .filter(c => isBuilding.has(this.key(...c)) && !oxxoCells.has(this.key(...c)));
            const cell = free.find(c => facesRoad(...c)) ?? free[0];
            if (cell) oxxoCells.add(this.key(...cell));
        }

        // un edificio por celda, elegido segun su posicion y con el frente hacia una calle vecina
        for (const [x, z] of buildingCells) {
            const isOxxo = oxxoCells.has(this.key(x, z));
            const i = (x * 7 + z * 13) % BUILDINGS.length;
            const face = Object.values(DIRS).find(d => this.roads.has(this.key(x + d[0], z + d[1]))) ?? [0, 1];
            const s = isOxxo ? this.oxxoScale : this.buildingScale[i];
            this.statics.push({ name: isOxxo ? 'oxxo' : `building${i}`, world: world(
                M4.translation(V3.create(x, 0, z)),
                M4.rotationY(Math.atan2(face[0], face[1])),
                M4.scale(V3.create(s, s, s))) });
        }

        // cada luz de la torreta es tambien una luz puntual, apagada mientras no haya ambulancia
        for (let n = 0; n < MAX_AMBULANCES; n++) {
            this.sirenLamps.push(SIRENS.map((_, i) => {
                const lamp = new Light3D(100 + i, [0, 0, 0], WHITE, WHITE, WHITE);
                this.addLight(`siren${n}_${i}`, lamp);
                return lamp;
            }));
        }

        return { width, height };
    }

    // avanza un step en el servidor y lee los contadores, los semaforos y los vehiculos
    async updateFromServer(): Promise<void> {
        const update = await fetch(`${agent_server_uri}update?ambulancias=${this.settings.ambulances}`);
        // si el servidor se prendio despues que el visor todavia no tiene modelo, asi que se crea
        if (!update.ok) {
            await initAgentsModel();
            return;
        }
        const { autosGenerados, autosLlegados, autosCirculando } = await update.json();
        Object.assign(this.counters, { autosGenerados, autosLlegados, autosCirculando });
        const [agents, lights] = await Promise.all(
            ['getAgents', 'getLights'].map(route => fetch(agent_server_uri + route).then(r => r.json())));

        for (const { x, z, state } of lights.lights) {
            const light = this.lightAt.get(this.key(x, z));
            if (light) light.green = state;
        }

        // cada vehiculo sale de donde estaba y va a su nueva celda; los nuevos aparecen mirando hacia su calle
        const seen = new Set<string>();
        for (const a of agents.positions) {
            const to: Vec2 = [a.x, a.z];
            const car = this.cars.get(a.id);
            seen.add(a.id);
            if (!car) {
                const angle = yaw(this.roads.get(this.key(...to)) ?? [1, 0]);
                this.cars.set(a.id, { from: to, to, yawFrom: angle, yawTo: angle, spin: 0, ambulance: a.ambulance, color: Number(a.id) % CAR_COLORS.length });
                continue;
            }
            car.from = car.to;
            car.to = to;
            car.yawFrom = car.yawTo;
            if (to[0] !== car.from[0] || to[1] !== car.from[1]) car.yawTo = yaw([to[0] - car.from[0], to[1] - car.from[1]]);
        }
        // los que ya llegaron a su destino salen del mapa
        for (const id of this.cars.keys()) {
            if (!seen.has(id)) this.cars.delete(id);
        }
    }

    // dibuja un modelo con phong, normal es la inversa transpuesta de su matriz de mundo
    drawPhong(name: string, vp: Mat4, w: Mat4, normal: Mat4 = M4.transpose(M4.inverse(w))): void {
        this.drawObject(name, {
            u_world: w,
            u_worldViewProjection: M4.multiply(vp, w),
            u_worldInverseTransform: normal,
            u_ambientColor: WHITE,
            u_diffuseColor: WHITE,
            u_specularColor: [0.25, 0.25, 0.25, 1],
            u_shininess: 50,
        });
    }

    // piso con su textura, sin brillo especular para que el asfalto no parezca mojado
    drawFloor(vp: Mat4): void {
        const w = M4.identity();
        this.drawObject('floor', {
            u_world: w,
            u_worldViewProjection: M4.multiply(vp, w),
            u_worldInverseTransform: w,
            u_ambientColor: WHITE,
            u_diffuseColor: WHITE,
            u_specularColor: [0.05, 0.05, 0.05, 1],
            u_shininess: 20,
            u_texture: this.floorTexture,
        });
    }

    drawFlat(name: string, vp: Mat4, w: Mat4, color: Color): void {
        this.drawObject(name, { u_transforms: M4.multiply(vp, w), u_color: color });
    }

    // datos de las luces que comparten todos los modelos, como en 06_light_textures del profesor
    // matriz de mundo de un vehiculo segun su celda, su avance y su direccion
    // se dibuja entre su celda anterior y la actual segun lo que va del step,
    // y gira en la primera mitad del step para que un cambio de carril se vea en diagonal
    carWorld(car: Car): Mat4 {
        const u = Math.min(1, this.stepClock / this.settings.lightStepMs);
        const x = car.from[0] + (car.to[0] - car.from[0]) * u;
        const z = car.from[1] + (car.to[1] - car.from[1]) * u;
        return world(
            M4.translation(V3.create(x, 0.02, z)),
            M4.rotationY(lerpAngle(car.yawFrom, car.yawTo, Math.min(1, u * 2))),
            M4.scale(V3.create(CAR_SCALE, CAR_SCALE, CAR_SCALE)));
    }

    // color de cada luz de la torreta: alterna rojo y azul 4 veces por segundo
    sirenColor(i: number): Color {
        return (i === 0) === (Math.floor(this.time * 4) % 2 === 0) ? RED : BLUE;
    }

    setLightUniforms(): void {
        const s = this.settings;
        const scaled = (c: Color, k: number): Color => [c[0] * k, c[1] * k, c[2] * k, 1];
        // cada semaforo alumbra de verde o de rojo segun su estado
        for (const signal of this.signals) {
            signal.light.setColor(scaled(signal.green ? this.lenses.green.color : this.lenses.red.color, s.stoplightIntensity));
        }
        // las luces de la torreta siguen a cada ambulancia, las que sobran se apagan
        const ambulances = [...this.cars.values()].filter(c => c.ambulance);
        this.sirenLamps.forEach((lamps, n) => {
            const car = ambulances[n];
            const w = car && this.carWorld(car);
            lamps.forEach((lamp, i) => {
                if (!car) return lamp.setColor([0, 0, 0, 1]);
                const [x, y, z] = transformPoint(w, SIRENS[i]);
                lamp.position = { x, y, z };
                lamp.setColor(scaled(this.sirenColor(i), s.sirenIntensity));
            });
        });
        let lightPositions: number[] = [], lightDiffuses: number[] = [], lightSpeculars: number[] = [];
        for (const [, light] of this.allLights) {
            lightPositions = lightPositions.concat(...light.posArray);
            lightDiffuses = lightDiffuses.concat(...light.diffuse);
            lightSpeculars = lightSpeculars.concat(...light.specular);
        }

        for (const name of ['phong', 'ground']) {
        const program = this.getProgram(name);
        this.gl.useProgram(program.program);
        twgl.setUniforms(program, {
            u_viewWorldPosition: this.camera.posArray,
            u_ambientLight: s.ambientColor,
            u_numLights: this.allLights.size,
            u_lightWorldPosition: lightPositions,
            u_diffuseLight: lightDiffuses,
            u_specularLight: lightSpeculars,
            u_constant: s.constant,
            u_linear: s.linear,
            u_quadratic: s.quadratic,
        });
        }
    }

    // dibuja el cuerpo del semaforo y sus micas, la del estado actual encendida
    drawStoplight(signal: Light, vp: Mat4): void {
        for (const [key, lens] of Object.entries(this.lenses)) {
            const on = (key === 'green' && signal.green) || (key === 'red' && !signal.green);
            const f = on ? 1 : LENS_OFF;
            const [cx, cy, cz] = lens.center;
            const color: Color = [lens.color[0] * f, lens.color[1] * f, lens.color[2] * f, 1];
            // la mica de atras se refleja en z para quedar del otro lado de la caja
            for (const [z, sz] of [[LENS_FRONT_Z, LENS_SCALE], [LENS_BACK_Z, -LENS_SCALE]]) {
                this.drawFlat(lens.name, vp, world(
                    signal.world,
                    M4.translation(V3.create(cx, cy, z)),
                    M4.scale(V3.create(LENS_SCALE, LENS_SCALE, sz)),
                    M4.translation(V3.create(-cx, -cy, -cz))), color);
            }
        }
    }

    render(deltaTime: number): void {
        const { gl } = this;
        const dt = Math.min(deltaTime, 100) / 1000;

        // limpia cada cuadro con el cielo transparente, asi solo se dibuja la ciudad encima del fondo
        gl.clearColor(SKY[0], SKY[1], SKY[2], SKY[3]);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);

        // pide el siguiente step al servidor cuando termina la animacion del actual
        if (!this.settings.paused) {
            this.time += dt;
            this.stepClock += dt * 1000;
            if (this.stepClock >= this.settings.lightStepMs && !this.waiting) {
                this.waiting = true;
                this.updateFromServer().catch(console.log).finally(() => {
                    this.waiting = false;
                    this.stepClock = 0;
                });
            }
        }
        this.camera.checkKeys();
        const vp = this.camera.setupViewProjection(gl);
        this.setLightUniforms();

        this.drawFloor(vp);
        for (const s of this.statics) {
            if (s.flat) {
                this.drawFlat(s.name, vp, s.world, DESTINATION);
            } else {
                // la matriz de las normales de un objeto fijo se calcula una sola vez
                s.normal ??= M4.transpose(M4.inverse(s.world));
                this.drawPhong(s.name, vp, s.world, s.normal);
            }
        }

        for (const signal of this.signals) this.drawStoplight(signal, vp);

        for (const car of this.cars.values()) {
            const carWorld = this.carWorld(car);
            // gira las ruedas segun lo que avanzo desde el cuadro anterior
            const p: Vec2 = [carWorld[12], carWorld[14]];
            if (car.last) car.spin -= Math.hypot(p[0] - car.last[0], p[1] - car.last[1]) / (WHEEL_SCALE * CAR_SCALE);
            car.last = p;
            // dibuja la ambulancia o un auto normal
            this.drawPhong(car.ambulance ? 'ambulance' : `car${car.color}`, vp, carWorld);

            // dibuja las dos luces de la torreta sobre la ambulancia
            if (car.ambulance) {
                SIRENS.forEach(([sx, sy, sz], i) => {
                    this.drawFlat('sphere', vp, world(
                        carWorld,
                        M4.translation(V3.create(sx, sy, sz)),
                        M4.scale(V3.create(0.35, 0.35, 0.35))), this.sirenColor(i));
                });
            }

            // la ambulancia trae sus ruedas en el modelo
            if (car.ambulance) continue;

            // cada rueda: matriz del auto, posicion en el auto, giro y orientacion del eje
            for (const [wx, wy, wz] of WHEELS) {
                this.drawPhong('wheel', vp, world(
                    carWorld,
                    M4.translation(V3.create(wx, wy, wz)),
                    M4.rotationZ(car.spin),
                    M4.rotationY(Math.PI / 2),
                    M4.scale(V3.create(WHEEL_SCALE, WHEEL_SCALE, WHEEL_SCALE))));
            }
        }
    }

    setupUI(): void {
        const gui = new GUI();
        gui.add(this.settings, 'lightStepMs', 100, 2000).name('ms por step');
        gui.add(this.settings, 'paused').name('pausa');
        gui.add(this.settings, 'ambulances', 0, MAX_AMBULANCES, 1).name('ambulancias');
        // contadores del modelo, solo se leen
        const autos = gui.addFolder('autos');
        autos.add(this.counters, 'autosGenerados').name('generados').listen().disable();
        autos.add(this.counters, 'autosLlegados').name('llegados').listen().disable();
        autos.add(this.counters, 'autosCirculando').name('circulando').listen().disable();
        const lights = gui.addFolder('luces');
        lights.addColor(this.settings, 'ambientColor');
        lights.add(this.settings, 'stoplightIntensity', 0, 5).name('intensidad semaforos');
        lights.add(this.settings, 'sirenIntensity', 0, 5).name('intensidad torretas');
        lights.add(this.settings, 'constant', 0, 2).decimals(2);
        lights.add(this.settings, 'linear', 0, 2).decimals(3);
        lights.add(this.settings, 'quadratic', 0, 5).decimals(3);
    }
}

async function main(): Promise<void> {
    const canvas = document.querySelector('canvas');
    if (!canvas) throw new Error('No canvas element found in the document');
    const gl = canvas.getContext('webgl2');
    if (!gl) throw new Error('WebGL2 is not supported by this browser');

    // los colores de las texturas se leen antes de crear los modelos
    const streetAtlas = new Image();
    streetAtlas.src = streetAtlasUrl;
    await streetAtlas.decode();
    const cityPixels = await loadPixels(cityTextureUrl);
    // crea el modelo de mesa antes de pedir sus steps
    await initAgentsModel();
    const scene = new ModelViewerScene(gl, streetAtlas, cityPixels);
    scene.setupUI();
    scene.draw(0);
}

main();
