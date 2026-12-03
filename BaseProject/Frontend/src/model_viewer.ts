/*
 * visor de modelos: dibuja el mapa 2025 con los modelos 3d, sin el servidor de mesa
 *
 * - calles: road-square de kenney
 * - edificios: modelos de kenney city kit commercial y low-poly-building, uno por celda, y un oxxo junto a cada destino
 * - semaforos: stoplight_1, su mica verde o roja se enciende segun su estado
 * - autos de muestra: car-2024-301 con 4 ruedas que giran con matrices
 * - ambulancia: modelo ambulance con una torreta roja y azul que parpadea
 * - iluminacion phong: luz ambiental y 3 luces puntuales con atenuacion, como 06_light_textures del profesor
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

import vsPhongGLSL from '../assets/shaders/vs_multi_lights_attenuation.glsl?raw';
import fsPhongGLSL from '../assets/shaders/fs_multi_lights_attenuation.glsl?raw';
import vsFlatGLSL from '../assets/shaders/vs_flat.glsl?raw';
import fsFlatGLSL from '../assets/shaders/fs_flat.glsl?raw';

import mapString from '../assets/maps/2025_base.txt?raw';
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
import roadObj from '../assets/models/road-square.obj?raw';
import cubeObj from '../assets/models/cube_normals.obj?raw';
import sphereObj from '../assets/models/sphere_flat.obj?raw';
import roadTextureUrl from '../assets/models/Textures/colormap.png';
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
const SKY: Color = [0.55, 0.7, 0.85, 1];
const DESTINATION: Color = [0.2, 0.75, 0.35, 1];

// escala del semaforo y de sus micas sobre su propio centro para que se vean de lejos
const STOPLIGHT_SCALE = 0.8;
const LENS_SCALE = 1.5;
// una mica apagada conserva esta parte de su color
const LENS_OFF = 0.2;
// en el modelo las micas quedan dentro de la caja, que va de z -0.046 a 0.132,
// asi que se dibujan al frente de la visera y tambien en la parte de atras
const LENS_FRONT_Z = 0.14;
const LENS_BACK_Z = -0.06;

// posicion de las luces de la torreta sobre el techo
const SIRENS: [number, number, number][] = [[1.2, 5.05, 1.9], [1.2, 5.05, -1.9]];
// la ambulancia va 1.6 veces mas rapido que los autos
const AMBULANCE_SPEEDUP = 1.6;

// multiplica las matrices de izquierda a derecha
function world(...mats: Mat4[]): Mat4 {
    return mats.reduce((acc, m) => M4.multiply(acc, m));
}

// angulo en y para que el modelo apunte en la direccion dx, dz
function yaw(d: Vec2): number {
    return Math.atan2(-d[1], d[0]);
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
interface Light { x: number; z: number; dir: Vec2; green: boolean; period: number; world: Mat4; }
// mica del semaforo: nombre del objeto, color encendido y centro en el modelo
interface Lens { name: string; color: Color; center: number[]; }
// ambulance indica si el auto es la ambulancia
// yieldSide guarda hacia que lado se movio el auto para dejar pasar a la ambulancia
// color es el indice del color de su carroceria
interface Car { cell: Vec2; dir: Vec2; start: Vec2; progress: number; spin: number; ambulance?: boolean; yieldSide?: Vec2; color?: number; }

class ModelViewerScene extends Scene {
    settings = {
        carSpeed: 1.5, lightStepMs: 500, paused: false,
        // colores de las luces, con los nombres de 06_light_textures del profesor
        ambientColor: [0.3, 0.3, 0.3, 1.0],
        lightColor1: [1.0, 1.0, 1.0, 1.0],
        lightColor2: [1.0, 1.0, 1.0, 1.0],
        lightColor3: [1.0, 1.0, 1.0, 1.0],
        // atenuacion 1 / (constant + linear d + quadratic d^2)
        constant: 1.0,
        linear: 0.03,
        quadratic: 0.003,
    };
    // posicion y color de las 3 luces sobre la ciudad
    lightInfo = {
        'light1': { id: 1, position: [9, 14, 9], color: this.settings.lightColor1 },
        'light2': { id: 2, position: [27, 14, 26], color: this.settings.lightColor2 },
        'light3': { id: 3, position: [27, 14, 9], color: this.settings.lightColor3 },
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
    cars: Car[] = [];
    // escala de cada modelo de edificio para que quepa en su celda
    buildingScale: number[] = [];
    oxxoScale = 1;
    step = 0;
    lightClock = 0;
    time = 0;

    constructor(gl: WebGL2RenderingContext, roadPixels: ImageData, cityPixels: ImageData) {
        super(gl, {
            phong: { vs: vsPhongGLSL, fs: fsPhongGLSL },
            flat: { vs: vsFlatGLSL, fs: fsFlatGLSL },
        });

        const white = WHITE;
        const road = loadModel(roadObj);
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
        this.addObject('road', 'phong', withColors(road, textureColors(road, roadPixels)), white);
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

        for (const [name, info] of Object.entries(this.lightInfo)) {
            this.addLight(name, new Light3D(info.id, info.position, this.settings.ambientColor as Color, info.color as Color, info.color as Color));
        }

        const { width, height } = this.loadMap(mapString);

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
                    this.statics.push({ name: 'road', world: M4.translation(V3.create(x, 0, z)) });
                } else if (ch === 'S' || ch === 's') {
                    lightCells.push({ x, z, ch });
                    this.statics.push({ name: 'road', world: M4.translation(V3.create(x, 0, z)) });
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
            // S cambia cada 15 steps y empieza en rojo, s cada 7 y empieza en verde
            const light: Light = { x, z, dir, green: ch === 's', period: ch === 'S' ? 15 : 7, world: w };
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

        // dos ambulancias: esquina superior izquierda y esquina inferior derecha
        const corners: Vec2[] = [[0, height - 1], [width - 1, 0]];
        const cornerKeys = corners.map(c => this.key(...c));

        // un auto de muestra cada 40 celdas de calle, sin usar las celdas de las ambulancias
        [...this.roads.entries()].filter(([k], i) => i % 40 === 0 && !cornerKeys.includes(k)).forEach(([k, dir], n) => {
            const [x, z] = k.split(',').map(Number);
            this.cars.push({ cell: [x, z], dir, start: [x, z], progress: 0, spin: 0, color: n % CAR_COLORS.length });
        });

        for (const corner of corners) {
            const cornerDir = this.roads.get(this.key(...corner));
            if (cornerDir) {
                this.cars.push({ cell: corner, dir: cornerDir, start: corner, progress: 0, spin: 0, ambulance: true });
            }
        }

        return { width, height };
    }

    // posicion actual de un vehiculo en el mapa
    position(car: Car): Vec2 {
        return [car.cell[0] + car.dir[0] * car.progress, car.cell[1] + car.dir[1] * car.progress];
    }

    // regresa true si algun auto, sin contar la ambulancia, esta a menos de 0.9 de p
    carNear(p: Vec2, except: Car): boolean {
        return this.cars.some(c => {
            if (c === except || c.ambulance) return false;
            const q = this.position(c);
            return Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.9;
        });
    }

    // regresa true si avanzar dejaria al auto a menos de 0.9 de un vehiculo que va adelante en su mismo sentido
    vehicleAhead(car: Car, dist: number): boolean {
        const p = this.position(car);
        const np: Vec2 = [p[0] + car.dir[0] * dist, p[1] + car.dir[1] * dist];
        return this.cars.some(c => {
            if (c === car || c.dir[0] !== car.dir[0] || c.dir[1] !== car.dir[1]) return false;
            const q = this.position(c);
            const ahead = (q[0] - p[0]) * car.dir[0] + (q[1] - p[1]) * car.dir[1] > 0;
            return ahead && Math.hypot(q[0] - np[0], q[1] - np[1]) < 0.9;
        });
    }

    // si la ambulancia viene hasta 3 celdas detras en su carril, el auto se pasa al carril de al lado
    // y cuando la ambulancia ya paso regresa a su carril original
    yieldToAmbulance(car: Car, ambulances: Car[]): void {
        const sameDir = (d: Vec2) => d[0] === car.dir[0] && d[1] === car.dir[1];
        const behind = (cell: Vec2) => ambulances.some(a => sameDir(a.dir) && [1, 2, 3].some(k =>
            a.cell[0] === cell[0] - car.dir[0] * k && a.cell[1] === cell[1] - car.dir[1] * k));

        if (!car.yieldSide) {
            if (!behind(car.cell)) return;
            for (const side of [[car.dir[1], car.dir[0]], [-car.dir[1], -car.dir[0]]] as Vec2[]) {
                const lane: Vec2 = [car.cell[0] + side[0], car.cell[1] + side[1]];
                const laneDir = this.roads.get(this.key(...lane));
                if (laneDir && sameDir(laneDir) && !this.carNear(this.position({ ...car, cell: lane }), car)) {
                    car.cell = lane;
                    car.yieldSide = side;
                    return;
                }
            }
            return;
        }

        const lane: Vec2 = [car.cell[0] - car.yieldSide[0], car.cell[1] - car.yieldSide[1]];
        const laneDir = this.roads.get(this.key(...lane));
        if (!laneDir || !sameDir(laneDir)) {
            car.yieldSide = undefined;
            return;
        }
        const back = this.position({ ...car, cell: lane });
        const ambulanceNear = ambulances.some(c => {
            const a = this.position(c);
            return Math.hypot(a[0] - back[0], a[1] - back[1]) < 0.9;
        });
        if (behind(lane) || ambulanceNear || this.carNear(back, car)) return;
        car.cell = lane;
        car.yieldSide = undefined;
    }

    // avanza los autos celda por celda; si se acaba la calle regresan a su inicio
    moveCars(dt: number): void {
        const ambulances = this.cars.filter(c => c.ambulance);
        for (const car of this.cars) {
            if (!car.ambulance) this.yieldToAmbulance(car, ambulances);

            // distancia que avanza en este cuadro, mayor si es la ambulancia
            const dist = this.settings.carSpeed * dt * (car.ambulance ? AMBULANCE_SPEEDUP : 1);

            // sin calle adelante solo regresa a su inicio si no hay otro vehiculo ahi
            if (!this.roads.has(this.key(car.cell[0] + car.dir[0], car.cell[1] + car.dir[1])) && car.progress < 0.15) {
                const startBusy = this.cars.some(c => {
                    const q = this.position(c);
                    return c !== car && Math.hypot(q[0] - car.start[0], q[1] - car.start[1]) < 0.9;
                });
                if (startBusy) continue;
            }

            if (!car.ambulance) {
                // el auto espera antes de un semaforo en rojo, salvo si ya iba entrando
                const light = this.lightAt.get(this.key(car.cell[0] + car.dir[0], car.cell[1] + car.dir[1]));
                if (light && !light.green && car.progress < 0.15) continue;
                // el auto espera si alcanzaria al vehiculo de adelante
                if (this.vehicleAhead(car, dist)) continue;
            }

            // la ambulancia espera si avanzar la pondria encima de un auto o de la otra ambulancia
            if (car.ambulance) {
                const p = this.position(car);
                if (this.carNear([p[0] + car.dir[0] * dist, p[1] + car.dir[1] * dist], car) || this.vehicleAhead(car, dist)) continue;
            }

            car.progress += dist;
            // gira las ruedas segun la distancia recorrida
            car.spin -= dist / (WHEEL_SCALE * CAR_SCALE);
            while (car.progress >= 1) {
                car.progress -= 1;
                const next: Vec2 = [car.cell[0] + car.dir[0], car.cell[1] + car.dir[1]];
                const nextDir = this.roads.get(this.key(...next));
                if (nextDir) {
                    car.cell = next;
                    car.dir = nextDir;
                } else {
                    car.cell = [...car.start];
                    car.dir = this.roads.get(this.key(...car.start))!;
                }
            }
        }
    }

    updateLights(dt: number): void {
        this.lightClock += dt * 1000;
        while (this.lightClock >= this.settings.lightStepMs) {
            this.lightClock -= this.settings.lightStepMs;
            this.step++;
            for (const light of this.signals) {
                if (this.step % light.period === 0) light.green = !light.green;
            }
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

    drawFlat(name: string, vp: Mat4, w: Mat4, color: Color): void {
        this.drawObject(name, { u_transforms: M4.multiply(vp, w), u_color: color });
    }

    // datos de las luces que comparten todos los modelos, como en 06_light_textures del profesor
    setLightUniforms(): void {
        const s = this.settings;
        let lightPositions: number[] = [], lightDiffuses: number[] = [], lightSpeculars: number[] = [];
        for (const [, light] of this.allLights) {
            lightPositions = lightPositions.concat(...light.posArray);
            lightDiffuses = lightDiffuses.concat(...light.diffuse);
            lightSpeculars = lightSpeculars.concat(...light.specular);
        }

        const program = this.getProgram('phong');
        this.gl.useProgram(program.program);
        twgl.setUniforms(program, {
            u_viewWorldPosition: this.camera.posArray,
            u_ambientLight: s.ambientColor,
            u_lightWorldPosition: lightPositions,
            u_diffuseLight: lightDiffuses,
            u_specularLight: lightSpeculars,
            u_constant: s.constant,
            u_linear: s.linear,
            u_quadratic: s.quadratic,
        });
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

        gl.clearColor(SKY[0], SKY[1], SKY[2], 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);

        if (!this.settings.paused) {
            this.moveCars(dt);
            this.updateLights(dt);
            this.time += dt;
        }
        // alterna rojo y azul en la torreta 4 veces por segundo
        const sirenPhase = Math.floor(this.time * 4) % 2 === 0;

        this.camera.checkKeys();
        const vp = this.camera.setupViewProjection(gl);
        this.setLightUniforms();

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

        // una esfera en la posicion de cada luz, como en el ejemplo del profesor
        for (const [, light] of this.allLights) {
            this.drawFlat('sphere', vp, world(M4.translation(light.posArray), M4.scale(V3.create(0.3, 0.3, 0.3))), light.specular);
        }

        for (const car of this.cars) {
            const x = car.cell[0] + car.dir[0] * car.progress;
            const z = car.cell[1] + car.dir[1] * car.progress;
            const carWorld = world(
                M4.translation(V3.create(x, 0.02, z)),
                M4.rotationY(yaw(car.dir)),
                M4.scale(V3.create(CAR_SCALE, CAR_SCALE, CAR_SCALE)));
            // dibuja la ambulancia o un auto normal
            this.drawPhong(car.ambulance ? 'ambulance' : `car${car.color ?? 0}`, vp, carWorld);

            // dibuja las dos luces de la torreta sobre la ambulancia
            if (car.ambulance) {
                SIRENS.forEach(([sx, sy, sz], i) => {
                    this.drawFlat('sphere', vp, world(
                        carWorld,
                        M4.translation(V3.create(sx, sy, sz)),
                        M4.scale(V3.create(0.35, 0.35, 0.35))), (i === 0) === sirenPhase ? RED : BLUE);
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
        gui.add(this.settings, 'carSpeed', 0, 5).name('autos (celdas/s)');
        gui.add(this.settings, 'lightStepMs', 100, 2000).name('ms por step');
        gui.add(this.settings, 'paused').name('pausa');
        const lights = gui.addFolder('luces');
        lights.addColor(this.settings, 'ambientColor');
        for (const [name, light] of this.allLights) {
            const folder = lights.addFolder(name);
            folder.add(light.position, 'x', -10, 46);
            folder.add(light.position, 'y', 0, 40);
            folder.add(light.position, 'z', -10, 46);
            folder.addColor(light, 'diffuse').onChange((c: Color) => { light.specular = c; });
        }
        lights.add(this.settings, 'constant', 0, 2).decimals(2);
        lights.add(this.settings, 'linear', 0, 0.2).decimals(3);
        lights.add(this.settings, 'quadratic', 0, 0.02).decimals(4);
    }
}

async function main(): Promise<void> {
    const canvas = document.querySelector('canvas');
    if (!canvas) throw new Error('No canvas element found in the document');
    const gl = canvas.getContext('webgl2');
    if (!gl) throw new Error('WebGL2 is not supported by this browser');

    // los colores de las texturas se leen antes de crear los modelos
    const [roadPixels, cityPixels] = await Promise.all([loadPixels(roadTextureUrl), loadPixels(cityTextureUrl)]);
    const scene = new ModelViewerScene(gl, roadPixels, cityPixels);
    scene.setupUI();
    scene.draw(0);
}

main();
