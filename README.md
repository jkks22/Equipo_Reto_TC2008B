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

Con los valores por defecto tarda unos 16 minutos.

## Créditos

Basado en el código del repositorio [TC2008B](https://github.com/gilecheverria/TC2008B) de Gilberto Echeverría Furió.
