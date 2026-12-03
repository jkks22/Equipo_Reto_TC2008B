/*
 * Piso de la ciudad: un solo plano con una textura que se arma al cargar.
 * El asfalto y la banqueta salen de la textura de la calle (street_atlas.png,
 * recortes reducidos de road_Polygon_1_BaseColor.png) y las rayas se pintan
 * segun los vecinos de cada celda del mapa.
 * declaracion de ia: se uso ia para construir este archivo: armar la textura con el atlas de la calle,
 * pintar las rayas segun los vecinos de cada celda y el plano con sus coordenadas de textura.
 */

'use strict';

// pixeles por celda en la textura del piso
const PX = 64;
// recortes dentro del atlas: asfalto 128x128 en (0,0) y banqueta 64x64 en (128,0)
const ASPHALT = { x: 0, y: 0, size: 128 };
const SIDEWALK = { x: 128, y: 0, size: 64 };

const LINE_WHITE = '#e8e6da';
const LINE_YELLOW = '#e2b21c';

type Dir = [number, number];

// sentido en la rejilla del archivo (x a la derecha, y hacia abajo)
const FILE_DIRS: Record<string, Dir> = { '>': [1, 0], '<': [-1, 0], '^': [0, -1], 'v': [0, 1] };
const isRoad = (ch: string | undefined) => ch !== undefined && (ch in FILE_DIRS || ch === 'S' || ch === 's');

// pinta una celda del recorte, espejada en celdas alternas para que no se note el mosaico
function paintTile(ctx: CanvasRenderingContext2D, atlas: HTMLImageElement, tile: typeof ASPHALT,
                   c: number, r: number, mirror: boolean): void {
    ctx.save();
    ctx.translate(c * PX + (mirror ? PX : 0), r * PX);
    ctx.scale(mirror ? -1 : 1, 1);
    ctx.drawImage(atlas, tile.x, tile.y, tile.size, tile.size, 0, 0, PX, PX);
    ctx.restore();
}

export function buildFloorTexture(lines: string[], atlas: HTMLImageElement): HTMLCanvasElement {
    const rows = lines.length, cols = lines[0].length;
    const canvas = document.createElement('canvas');
    canvas.width = cols * PX;
    canvas.height = rows * PX;
    const ctx = canvas.getContext('2d')!;
    const at = (c: number, r: number) => lines[r]?.[c];

    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const road = isRoad(at(c, r));
            paintTile(ctx, atlas, road ? ASPHALT : SIDEWALK, c, r, (c + r) % 2 === 1);
        }
    }

    const line = (x: number, y: number, w: number, h: number, color: string) => {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
    };
    const edge = PX * 0.07;
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const ch = at(c, r);
            if (!isRoad(ch)) continue;
            const dir = FILE_DIRS[ch!];
            const x0 = c * PX, y0 = r * PX;
            // lados: [vecino dx, dy]
            for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
                const nc = c + dx, nr = r + dy;
                const inside = nc >= 0 && nr >= 0 && nc < cols && nr < rows;
                if (!inside) continue;
                const n = at(nc, nr);
                // geometria de la raya sobre este lado
                const horizontal = dy !== 0;      // el lado corre a lo largo de x
                const px = horizontal ? x0 : (dx < 0 ? x0 : x0 + PX - edge);
                const py = horizontal ? (dy < 0 ? y0 : y0 + PX - edge) : y0;
                const w = horizontal ? PX : edge, h = horizontal ? edge : PX;
                if (!isRoad(n)) {
                    // orilla con la banqueta: raya blanca continua
                    line(px, py, w, h, LINE_WHITE);
                    continue;
                }
                const nd = FILE_DIRS[n!];
                // las rayas del centro solo van en los lados paralelos al sentido
                if (!dir || !nd) continue;
                const parallel = horizontal ? dir[1] === 0 : dir[0] === 0;
                if (!parallel) continue;
                if (dir[0] === nd[0] && dir[1] === nd[1]) {
                    // mismo sentido: raya blanca discontinua (cada celda aporta su mitad)
                    const len = PX / 4;
                    for (let k = 0; k < 2; k++) {
                        const off = k * PX / 2 + PX / 8;
                        if (horizontal) line(px + off, py, len, h, LINE_WHITE);
                        else line(px, py + off, w, len, LINE_WHITE);
                    }
                } else if (dir[0] === -nd[0] && dir[1] === -nd[1]) {
                    // sentidos contrarios: doble raya amarilla
                    line(px, py, w, h, LINE_YELLOW);
                }
            }
        }
    }
    return canvas;
}

// plano que cubre todo el mapa, con las celdas centradas en sus coordenadas enteras (x, z)
export function floorArrays(cols: number, rows: number) {
    const x0 = -0.5, x1 = cols - 0.5, z0 = -0.5, z1 = rows - 0.5;
    return {
        a_position: { numComponents: 3, data: [x0, 0, z0,  x1, 0, z0,  x1, 0, z1,  x0, 0, z1] },
        a_normal: { numComponents: 3, data: [0, 1, 0,  0, 1, 0,  0, 1, 0,  0, 1, 0] },
        // la fila de arriba del archivo es la z mas grande
        a_texCoord: { numComponents: 2, data: [0, 1,  1, 1,  1, 0,  0, 0] },
        indices: { numComponents: 3, data: [0, 2, 1,  0, 3, 2] },
    };
}
