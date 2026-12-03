# Equipo_Reto_TC2008B
# Reto: Movilidad Urbana

## Descripción

El reto consiste en proponer una solución al problema de movilidad urbana en México, mediante un enfoque que reduzca la congestión vehicular al simular de manera gráfica el tráfico, representando la salida de un sistema multiagentes.

Imagina una solución que implemente una de las siguientes estrategias de ejemplo:

- **Estacionamiento:** Controlar y asignar los espacios de estacionamiento disponibles en una zona de la ciudad, evitando así que los autos estén dando vueltas para encontrar estacionamiento.
- **Vehículo compartido:** Compartir tu vehículo con otras personas. Aumentando la ocupación de los vehículos, se reduciría el número de vehículos en las calles.
- **Rutas menos congestionadas:** Tomar las rutas menos congestionadas. Quizás no las más cortas, pero sí las rutas con menos tráfico. Más movilidad, menos consumo, menos contaminación.
- **Semáforos coordinados:** Que permita a los semáforos coordinar sus tiempos y, así, reducir la congestión de un cruce. O, quizás, indicar en qué momento un vehículo va a cruzar una intersección y que, de esta forma, el semáforo pueda determinar el momento y la duración de la luz verde.

## Etapas

Considera y reflexiona acerca de las siguientes preguntas para guiarte durante la solución del reto:

### Etapa 1.1: Modelación de agentes

- ¿Cómo se modela la circulación de un automóvil en un ambiente urbano?
- ¿Cómo se modela la circulación de un grupo de automóviles en un ambiente urbano?

### Etapa 1.2: Modelación gráfica en tres dimensiones

- ¿Cómo se diseña un sistema 3D para visualizar los datos de movimiento de los automóviles, resultado de la simulación?

### Etapa 2.1: Interacción entre agentes

- ¿Cómo negocian las personas en México el espacio que ocupa su automóvil, y cómo se puede modelar esta negociación?
- ¿Cómo se diseña e implementa un sistema que simule la ocurrencia de estos fenómenos para varios automovilistas?

### Etapa 2.2: Animación gráfica en tres dimensiones

- ¿Cómo se implementa un sistema 3D para visualizar los datos de movimiento de los automóviles, resultado de la simulación?

## Cómo correr el proyecto

El proyecto está en `BaseProject` y tiene dos servidores: el backend de Mesa con Flask en `TrafficBackend`, en el puerto 8585, y el visor WebGL con Vite en `Frontend`, en el puerto 5173. Cuando los dos están corriendo, el visor se abre en http://localhost:5173/.

### Con Docker Compose

Requiere [Docker Desktop](https://www.docker.com/products/docker-desktop/).

```bash
cd BaseProject
docker compose up --build
```

La primera vez construye las dos imágenes. Después basta con `docker compose up`. Para detenerlo: `Ctrl+C` y luego `docker compose down`.

### Local, sin Docker

Requiere Python 3.12 y Node.js 22 o más reciente.

1. Backend, en una terminal:

    ```bash
    cd BaseProject/TrafficBackend
    python -m venv .venv
    source .venv/bin/activate        # Windows: .venv\Scripts\activate
    pip install -r requirements.txt
    python city_server.py
    ```

2. Visor, en otra terminal:

    ```bash
    cd BaseProject/Frontend
    npm install
    npx vite
    ```

3. Abrir http://localhost:5173/ en una sola pestaña, porque cada pestaña avanza la misma simulación.

### Métricas

`metricas.py` corre la simulación sin visor y guarda las gráficas y tablas en `TrafficBackend/metricas/`. Usa el mismo entorno del backend, más numpy y matplotlib:

```bash
cd BaseProject/TrafficBackend
pip install numpy matplotlib
python metricas.py               # 10 corridas de 3000 steps con cada estrategia
python metricas.py --help        # opciones: --Steps, --Corridas, --Semilla, --Estrategia
```

Con los valores por defecto tarda entre 15 y 30 minutos, según la computadora. Con las mismas semillas (0–9) los CSV salen idénticos en cada corrida.

## Cómo funciona

| Parte | Carpeta | Puerto |
|---|---|---|
| Modelo de agentes (Mesa + Flask) | `BaseProject/TrafficBackend` | 8585 |
| Visor 3D (WebGL + Vite) | `BaseProject/Frontend` | 5173 |

Al cargar la página, el visor llama a `/init` para crear el modelo. Después, cada "ms por step" (500 por defecto) llama a:

| Endpoint | Qué hace |
|---|---|
| `/init` | Crea el modelo con el mapa 2026 |
| `/update?ambulancias=N` | Avanza un step, recibe el máximo de ambulancias del slider (0–4) y devuelve `autosGenerados`, `autosLlegados` y `autosCirculando` |
| `/getAgents` | Posición de cada vehículo y si es ambulancia |
| `/getLights` | Estado de cada semáforo |

El servidor guarda un solo modelo, así que dos pestañas abiertas avanzan la misma simulación.

### Estructura del código

| Archivo | Contenido |
|---|---|
| `TrafficBackend/city_server.py` | Servidor Flask con los endpoints |
| `TrafficBackend/traffic_base/model.py` | `CityModel`: carga el mapa, construye el grafo de calles con networkx, genera vehículos y lleva los contadores. Constantes: `CADA` (cada cuántos steps entra un auto por esquina), `PESO` (costo de una celda ocupada en la estrategia `congestion`), `MAX_REINTENTOS` |
| `TrafficBackend/traffic_base/agent.py` | `Car`, `Ambulance` (hereda de `Car`), `Traffic_Light`, `Destination`, `Obstacle`, `Road` |
| `TrafficBackend/city_files/2026_base.txt` | Mapa 2026; `mapDictionary.json` describe cada carácter |
| `TrafficBackend/metricas.py` | Corre el modelo sin visor y guarda CSV y gráficas en `TrafficBackend/metricas/` |
| `Frontend/src/model_viewer.ts` | Visor: carga los modelos, dibuja la escena y consulta al servidor |
| `Frontend/libs/` | `3d-lib.ts` y `obj_loader.ts` (completados por el equipo), `camera3d.ts`, `light3d.ts` y la escena con varios shaders, del repositorio del profesor |
| `Frontend/assets/shaders/` | `vs/fs_multi_lights_attenuation.glsl` (Phong con varias luces y atenuación) y `vs/fs_flat.glsl` (color plano, para las micas y los destinos) |

## Visor

### Controles

| Tecla | Acción |
|---|---|
| ← → ↑ ↓ | Girar la cámara alrededor del centro del mapa |
| W A S D | Desplazar la cámara |
| + / − | Acercar / alejar (zoom de 10 a 50) |

La cámara empieza a una distancia de 45, con azimut de 0.5 rad y elevación de 0.9 rad; proyección en perspectiva de 60°, planos cercano 1 y lejano 200.

En la interfaz (lil-gui):
- **autos:** contadores de autos totales, llegados y en el mapa.
- **luces:** color ambiental, intensidad de semáforos y torretas, y atenuación (constant, linear, quadratic).
- Slider de ambulancias (0–4) y "ms por step".

### Modelos 3D

Una celda del mapa mide 1 × 1 en la escena.

| Archivo | Tamaño en la escena |
|---|---|
| `car-2024-301.obj` + `.mtl` | 0.8 de largo; 7 colores de carrocería |
| `wheel.obj` | Escala 0.7 dentro del auto; 4 por auto |
| `ambulance.obj` + `.mtl` | 0.8 de largo |
| `stoplight_1.obj` + `.mtl` | Escala 0.8, unos 1.6 de alto |
| `building-a, b, c, d, f, g, h.obj` | Base de 0.95 de la celda |
| `building-skyscraper-a, b, e.obj` | Base de 0.95 de la celda |
| `low-poly-building.obj` y `oxxo.obj` + `.mtl` | Base de 0.95 de la celda |
| `cube_normals.obj` | 0.7 × 0.7 de base, una por destino |
| `sphere_flat.obj` | Escala 0.35 dentro de la ambulancia; 2 luces de torreta |

El semáforo se separa por material al cargarse: el cuerpo se dibuja con Phong y cada mica con el shader de color plano, agrandada 1.5 veces y dibujada al frente de la visera y por detrás para que se vea desde cualquier lado.

## Créditos

- Código base: repositorio [TC2008B](https://github.com/gilecheverria/TC2008B) de Gilberto Echeverría Furió.
- Edificios: [City Kit (Commercial)](https://www.kenney.nl/assets/city-kit-commercial) de Kenney, licencia CC0.
- Textura de la calle: [Road Avenue Street](https://sketchfab.com/3d-models/road--avenue--street-7f657c3eceb343ceaf5e542c50dab27a) de Mehdi Shahsavan, en Sketchfab, licencia CC BY 4.0.
- [Ambulance redo](https://sketchfab.com/3d-models/ambulance-redo-275b86ce7cfc457f821ea4f90a265b26) de JohnnySix, [OXXO](https://sketchfab.com/3d-models/oxxo-d4ae1a4390af4df2aab37c8656f41892) de ForgotMyPassword y [Low poly building](https://sketchfab.com/3d-models/low-poly-building-a7ea9379362244319e13dc8b22c460c6) de Ahmed Galeb, en Sketchfab, licencia CC BY 4.0.
