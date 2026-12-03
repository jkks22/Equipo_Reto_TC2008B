from mesa import Model
from mesa.discrete_space import OrthogonalMooreGrid
from .agent import *
import json
import networkx as nx

# sentido de cada calle como vector (x, y)
VECTORS = {"Right": (1, 0), "Left": (-1, 0), "Up": (0, 1), "Down": (0, -1)}
# maximo de carriles perpendiculares que se cruzan en linea recta
MAX_CROSSING = 4
# entra un auto por cada esquina libre cada CADA steps
CADA = 1
# costo extra de pasar por una celda ocupada con la estrategia congestion
PESO = 3
# veces que se vuelve a intentar mover a los autos bloqueados en un step
MAX_REINTENTOS = 20


class CityModel(Model):
    """
    Creates a model based on a city map.

    Args:
        N: Number of agents in the simulation
        seed: Random seed for the model
    """

    def __init__(self, N, seed=42, max_ambulancias=4, estrategia="corta"):

        super().__init__(seed=seed)

        # Load the map dictionary. The dictionary maps the characters in the map file to the corresponding agent.
        dataDictionary = json.load(open("city_files/mapDictionary.json"))

        self.num_agents = N
        self.traffic_lights = []
        self.road_dir = {}      # celda -> sentido de la calle
        self.light_at = {}      # celda -> semaforo
        self.destinations = []  # celdas de destino
        self.max_ambulancias = max_ambulancias
        self.estrategia = estrategia  # corta o congestion
        # contadores de autos, sin contar ambulancias
        self.autosGenerados = 0   # total de autos que han entrado
        self.autosLlegados = 0    # autos que llegaron a su destino
        self.autosCirculando = 0  # autos en el mapa en este step
        self.autosEntrando = 0    # autos que entraron en este step
        # datos para las metricas
        self.viajes = {"auto": [], "ambulancia": []}   # steps de cada viaje
        self.esperas = {"auto": [], "ambulancia": []}  # steps de mas sobre la ruta mas corta
        self.cedidos = 0          # veces que un auto se cambio de carril por una ambulancia
        self.movimientos = {}     # (anterior, celda, siguiente) -> veces
        self.detenido = None      # step en que ya no pudo entrar ningun auto

        # Load the map file. The map file is a text file where each character represents an agent.
        with open("city_files/2026_base.txt") as baseFile:
            lines = baseFile.readlines()
            self.width = len(lines[0].strip())
            self.height = len(lines)

            self.grid = OrthogonalMooreGrid(
                [self.width, self.height], capacity=100, torus=False
            )

            # Goes through each character in the map file and creates the corresponding agent.
            for r, row in enumerate(lines):
                for c, col in enumerate(row.strip()):

                    cell = self.grid[(c, self.height - r - 1)]

                    if col in ["v", "^", ">", "<"]:
                        agent = Road(self, cell, dataDictionary[col])
                        self.road_dir[cell.coordinate] = VECTORS[dataDictionary[col]]

                    elif col in ["S", "s"]:
                        agent = Traffic_Light(
                            self,
                            cell,
                            False if col == "S" else True,
                            int(dataDictionary[col]),
                        )
                        self.traffic_lights.append(agent)
                        self.light_at[cell.coordinate] = agent

                    elif col == "#":
                        agent = Obstacle(self, cell)

                    elif col == "D":
                        agent = Destination(self, cell)
                        self.destinations.append(cell.coordinate)

        self.light_dir = self.infer_light_directions()
        self.graph = self.build_graph()
        self.esquinas = [(0, 0), (self.width - 1, 0), (0, self.height - 1), (self.width - 1, self.height - 1)]

        self.running = True

    def infer_light_directions(self):
        """asigna a cada semaforo el sentido de la calle que entra a el"""
        light_dir = {}
        for coord in self.light_at:
            for vec in VECTORS.values():
                if self.road_dir.get((coord[0] - vec[0], coord[1] - vec[1])) == vec:
                    light_dir[coord] = vec
                    break
        return light_dir

    def dir_of(self, coord):
        """regresa el sentido de una celda, o None si no es transitable"""
        return self.road_dir.get(coord) or self.light_dir.get(coord)

    def build_graph(self):
        """construye el grafo dirigido de las celdas por donde puede pasar un auto"""
        g = nx.DiGraph()
        drivable = set(self.road_dir) | set(self.light_dir)

        for c in drivable:
            d = self.dir_of(c)
            back = (-d[0], -d[1])

            # avanzar en el sentido de la celda
            fwd = add(c, d)
            if fwd in drivable and self.dir_of(fwd) != back:
                g.add_edge(c, fwd)

            # girar hacia una celda vecina que va en el sentido del movimiento
            for v in VECTORS.values():
                n = add(c, v)
                if v != back and self.dir_of(n) == v:
                    g.add_edge(c, n)

            # cruzar derecho las celdas perpendiculares de un cruce
            run, q = [], fwd
            while q in drivable and len(run) < MAX_CROSSING:
                qd = self.dir_of(q)
                if qd[0] * d[0] + qd[1] * d[1] != 0:  # ya no es perpendicular
                    break
                run.append(q)
                q = add(q, d)
            if run and self.dir_of(q) == d:
                for a, b in zip([c] + run, run + [q]):
                    g.add_edge(a, b)

            # cambiar de carril en diagonal entre carriles del mismo sentido
            if c in self.road_dir:
                for side in [(d[1], d[0]), (-d[1], -d[0])]:
                    beside, target = add(c, side), add(fwd, side)
                    if (self.road_dir.get(fwd) == d and self.road_dir.get(beside) == d
                            and self.road_dir.get(target) == d):
                        g.add_edge(c, target)

        # entrar a un destino desde una calle vecina
        for dest in self.destinations:
            for v in VECTORS.values():
                n = add(dest, v)
                if n in self.road_dir:
                    g.add_edge(n, dest)

        return g

    def ocupada(self, coord, tipo=Car):
        """regresa True si en la celda hay un agente de tipo, por defecto un auto o una ambulancia"""
        return coord in self.graph and any(isinstance(a, tipo) for a in self.grid[coord].agents)

    def ruta(self, desde, destino, estrategia):
        """celdas que siguen hasta el destino; con congestion cada celda ocupada cuesta PESO pasos mas"""
        if estrategia == "congestion":
            ocupadas = {a.cell.coordinate for a in self.agents if isinstance(a, Car)}
            return nx.shortest_path(self.graph, desde, destino, weight=lambda a, b, _: 1 + PESO * (b in ocupadas))[1:]
        # cambiar de carril cuesta 0.01 extra para que no zigzaguee, y entre rutas iguales elige una al azar;
        # una ruta tiene menos de 100 pasos, asi que sigue siendo de las mas cortas y con menos cambios de carril
        return nx.shortest_path(self.graph, desde, destino,
                                weight=lambda a, b, _: 1 + 0.01 * (a[0] != b[0] and a[1] != b[1]) + 0.0001 * self.random.random())[1:]

    def largo(self, desde, destino):
        """celdas de la ruta mas corta"""
        return nx.shortest_path_length(self.graph, desde, destino)

    def hayRuta(self, desde, destino):
        return nx.has_path(self.graph, desde, destino)

    def step(self):
        """Advance the model by one step."""
        # entra un auto por cada esquina libre cada CADA steps, desde el step 1
        self.autosEntrando = 0
        # mientras haya menos ambulancias que el maximo del slider entra una por step,
        # antes que los autos, en la primera esquina libre rotando
        ambulancias = len(self.agents.select(agent_type=Ambulance))
        if ambulancias < self.max_ambulancias:
            k = self.steps % 4
            libres = [e for e in self.esquinas[k:] + self.esquinas[:k] if not self.ocupada(e)]
            if libres:
                Ambulance(self, self.grid[libres[0]])
        if (self.steps - 1) % CADA == 0:
            for esquina in self.esquinas:
                if not self.ocupada(esquina):
                    Car(self, self.grid[esquina])
                    self.autosEntrando += 1
            self.autosGenerados += self.autosEntrando
            # guarda el primer step sin lugar en ninguna esquina; la simulacion sigue corriendo
            if self.autosEntrando == 0 and self.detenido is None:
                self.detenido = self.steps
        # primero cambian los semaforos, despues se mueven las ambulancias y al final los autos
        self.agents.select(agent_type=Traffic_Light).do("step")
        self.agents.select(agent_type=Ambulance).shuffle_do("step")
        autos = self.agents.select(lambda a: type(a) is Car)
        autos.shuffle_do("step")
        # un auto que se topo con otro que avanzo despues en el mismo step lo intenta otra vez,
        # asi una fila avanza junta como al ponerse el verde
        for _ in range(MAX_REINTENTOS):
            bloqueados = [a for a in autos if a.cell is not None and a.bloqueado]
            antes = [a.cell for a in bloqueados]
            for a in bloqueados:
                a.step()
            if all(a.cell is c for a, c in zip(bloqueados, antes)):
                break
        self.autosCirculando = len(self.agents.select(lambda a: type(a) is Car))
