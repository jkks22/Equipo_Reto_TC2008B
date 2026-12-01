/*
 * visor de modelos: dibuja el mapa 2025 con los modelos 3d, sin el servidor de mesa
 *
 * - calles: road-square de kenney con su textura
 * - edificios: cube_normals con alturas distintas
 * - semaforos: stoplight_1 y una esfera con el color de la luz
 * - autos de muestra: car-2024-301 con 4 ruedas que giran con matrices
 * - ambulancia: el mismo auto en blanco con una torreta roja y azul
 */

'use strict';

import * as twgl from 'twgl-base.js';
import GUI from 'lil-gui';
import { M4, V3, type Mat4 } from '../libs/3d-lib';
import { Scene } from '../libs/scene_multi_shader.js';
import { type Color } from '../libs/color.ts';
import { Camera3D } from '../libs/camera3d.ts';
import { ObjLoader, type ObjArrays } from '../libs/obj_loader.ts';

import vsColorGLSL from '../assets/shaders/vs_color.glsl?raw';
import fsColorGLSL from '../assets/shaders/fs_color.glsl?raw';
import vsTextureGLSL from '../assets/shaders/vs_color_texture.glsl?raw';
import fsTextureGLSL from '../assets/shaders/fs_color_texture.glsl?raw';
import vsFlatGLSL from '../assets/shaders/vs_flat.glsl?raw';
import fsFlatGLSL from '../assets/shaders/fs_flat.glsl?raw';

import mapString from '../assets/maps/2025_base.txt?raw';
import carObj from '../assets/models/car-2024-301.obj?raw';
import carMtl from '../assets/models/car-2024-301.mtl?raw';
import wheelObj from '../assets/models/wheel.obj?raw';
import stoplightObj from '../assets/models/stoplight_1.obj?raw';
import stoplightMtl from '../assets/models/stoplight_1.mtl?raw';
import roadObj from '../assets/models/road-square.obj?raw';
import roadMtl from '../assets/models/road-square.mtl?raw';
import cubeObj from '../assets/models/cube_normals.obj?raw';
import sphereObj from '../assets/models/sphere_flat.obj?raw';
import colormapUrl from '../assets/models/Textures/colormap.png';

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

const GREEN: Color = [0.1, 0.9, 0.2, 1];
const RED: Color = [0.95, 0.1, 0.1, 1];
const BLUE: Color = [0.1, 0.3, 1, 1];

// material de la ambulancia: el del auto con la carroceria en blanco
const AMBULANCE_MTL = carMtl.replace(/(newmtl CarBodyMat[\s\S]*?\nKd )[^\n]*/, (_, head) => head + '0.95 0.95 0.95');
// posicion de las luces de la torreta sobre el techo
const SIRENS: [number, number, number][] = [[0, 3.5, 0.9], [0, 3.5, -0.9]];
const AMBULANCE_SPEEDUP = 1.6;

// multiplica las matrices de izquierda a derecha
function world(...mats: Mat4[]): Mat4 {
    return mats.reduce((acc, m) => M4.multiply(acc, m));
}

// angulo en y para que el modelo apunte hacia (dx, dz)
function yaw(d: Vec2): number {
    return Math.atan2(-d[1], d[0]);
}

function loadModel(obj: string, mtl?: string): ObjArrays {
    const loader = new ObjLoader();
    if (mtl) loader.loadMtl(mtl);
    return loader.loadObj(obj);
}

// oscurece el color de cada vertice segun su normal; tint reemplaza el color del material
function shade(arrays: ObjArrays, tint?: [number, number, number]): ObjArrays {
    const L = V3.normalize(V3.create(0.4, 1, 0.3));
    const n = arrays.a_normal.data, c = arrays.a_color.data;
    for (let i = 0; i < c.length / 4; i++) {
        const f = 0.45 + 0.55 * Math.max(0, n[3 * i] * L[0] + n[3 * i + 1] * L[1] + n[3 * i + 2] * L[2]);
        for (let k = 0; k < 3; k++) {
            c[4 * i + k] = (tint ? tint[k] : c[4 * i + k]) * f;
        }
    }
    return arrays;
}

interface Light { x: number; z: number; dir: Vec2; green: boolean; period: number; }
interface Car { cell: Vec2; dir: Vec2; start: Vec2; progress: number; spin: number; ambulance?: boolean; }

class ModelViewerScene extends Scene {
    settings = { carSpeed: 1.5, lightStepMs: 500, paused: false };
    camera: Camera3D;
    texture: WebGLTexture;
    // objetos fijos con su matriz de mundo
    statics: { name: string; world: Mat4; color?: Color }[] = [];
    roads = new Map<string, Vec2>();  // "x,z" -> sentido
    signals: Light[] = [];
    cars: Car[] = [];
    step = 0;
    lightClock = 0;
    time = 0;

    constructor(gl: WebGL2RenderingContext) {
        super(gl, {
            color: { vs: vsColorGLSL, fs: fsColorGLSL },
            texture: { vs: vsTextureGLSL, fs: fsTextureGLSL },
            flat: { vs: vsFlatGLSL, fs: fsFlatGLSL },
        });

        const white: Color = [1, 1, 1, 1];
        // calle con color base gris oscuro
        this.addObject('road', 'texture', shade(loadModel(roadObj, roadMtl), [0.25, 0.25, 0.28]), white);
        this.addObject('building', 'color', shade(loadModel(cubeObj), [0.62, 0.66, 0.75]), white);
        this.addObject('car', 'color', shade(loadModel(carObj, carMtl)), white);
        this.addObject('ambulance', 'color', shade(loadModel(carObj, AMBULANCE_MTL)), white);
        this.addObject('wheel', 'color', shade(loadModel(wheelObj), [0.12, 0.12, 0.12]), white);
        this.addObject('stoplight', 'color', shade(loadModel(stoplightObj, stoplightMtl)), white);
        this.addObject('sphere', 'flat', loadModel(sphereObj), white);
        this.addObject('destination', 'flat', loadModel(cubeObj), white);

        this.texture = twgl.createTexture(gl, {
            min: gl.NEAREST,
            mag: gl.NEAREST,
            // invierte el eje y de la textura
            flipY: true,
            src: colormapUrl,
        });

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
                    const h = 0.6 + ((x * 7 + z * 13) % 4) * 0.35;
                    this.statics.push({ name: 'building', world: world(
                        M4.translation(V3.create(x, h / 2, z)),
                        M4.scale(V3.create(0.45, h / 2, 0.45))) });
                } else if (ch === 'D') {
                    this.statics.push({ name: 'destination', color: [0.2, 0.75, 0.35, 1], world: world(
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
            // S cambia cada 15 steps y empieza en rojo, s cada 7 y empieza en verde
            this.signals.push({ x, z, dir, green: ch === 's', period: ch === 'S' ? 15 : 7 });
            this.statics.push({ name: 'stoplight', world: world(
                M4.translation(V3.create(x, 0, z)),
                M4.rotationY(yaw(dir) + Math.PI / 2),
                M4.scale(V3.create(0.5, 0.5, 0.5))) });
        }

        // un auto de muestra cada 40 celdas de calle
        [...this.roads.entries()].filter((_, i) => i % 40 === 0).forEach(([k, dir]) => {
            const [x, z] = k.split(',').map(Number);
            this.cars.push({ cell: [x, z], dir, start: [x, z], progress: 0, spin: 0 });
        });

        // ambulancia en la esquina superior izquierda
        const corner: Vec2 = [0, height - 1];
        const cornerDir = this.roads.get(this.key(...corner));
        if (cornerDir) {
            this.cars.push({ cell: corner, dir: cornerDir, start: corner, progress: 0, spin: 0, ambulance: true });
        }

        return { width, height };
    }

    // avanza los autos celda por celda; si se acaba la calle regresan a su inicio
    moveCars(dt: number): void {
        for (const car of this.cars) {
            const dist = this.settings.carSpeed * dt * (car.ambulance ? AMBULANCE_SPEEDUP : 1);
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

    drawColor(name: string, vp: Mat4, w: Mat4): void {
        this.drawObject(name, { u_worldViewProjection: M4.multiply(vp, w) });
    }

    drawFlat(name: string, vp: Mat4, w: Mat4, color: Color): void {
        this.drawObject(name, { u_transforms: M4.multiply(vp, w), u_color: color });
    }

    render(deltaTime: number): void {
        const { gl } = this;
        const dt = Math.min(deltaTime, 100) / 1000;

        gl.clearColor(0.55, 0.7, 0.85, 1);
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

        for (const s of this.statics) {
            if (s.name === 'road') {
                this.drawObject('road', { u_worldViewProjection: M4.multiply(vp, s.world), u_texture: this.texture });
            } else if (s.color) {
                this.drawFlat(s.name, vp, s.world, s.color);
            } else {
                this.drawColor(s.name, vp, s.world);
            }
        }

        for (const light of this.signals) {
            this.drawFlat('sphere', vp, world(
                M4.translation(V3.create(light.x, 1.15, light.z)),
                M4.scale(V3.create(0.09, 0.09, 0.09))), light.green ? GREEN : RED);
        }

        for (const car of this.cars) {
            const x = car.cell[0] + car.dir[0] * car.progress;
            const z = car.cell[1] + car.dir[1] * car.progress;
            const carWorld = world(
                M4.translation(V3.create(x, 0.02, z)),
                M4.rotationY(yaw(car.dir)),
                M4.scale(V3.create(CAR_SCALE, CAR_SCALE, CAR_SCALE)));
            this.drawColor(car.ambulance ? 'ambulance' : 'car', vp, carWorld);

            if (car.ambulance) {
                SIRENS.forEach(([sx, sy, sz], i) => {
                    this.drawFlat('sphere', vp, world(
                        carWorld,
                        M4.translation(V3.create(sx, sy, sz)),
                        M4.scale(V3.create(0.35, 0.35, 0.35))), (i === 0) === sirenPhase ? RED : BLUE);
                });
            }

            // cada rueda: matriz del auto, posicion en el auto, giro y orientacion del eje
            for (const [wx, wy, wz] of WHEELS) {
                this.drawColor('wheel', vp, world(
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
    }
}

function main(): void {
    const canvas = document.querySelector('canvas');
    if (!canvas) throw new Error('No canvas element found in the document');
    const gl = canvas.getContext('webgl2');
    if (!gl) throw new Error('WebGL2 is not supported by this browser');

    const scene = new ModelViewerScene(gl);
    scene.setupUI();
    scene.draw(0);
}

main();
