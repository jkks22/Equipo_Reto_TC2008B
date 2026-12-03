from mesa import Model
from mesa.discrete_space import OrthogonalMooreGrid
from .agent import *
import json
import networkx as nx

# sentido de cada calle como vector (x, y)
VECTORS = {"Right": (1, 0), "Left": (-1, 0), "Up": (0, 1), "Down": (0, -1)}
# maximo de carriles perpendiculares que se cruzan en linea recta
MAX_CROSSING = 4


def add(a, b):
    return (a[0] + b[0], a[1] + b[1])


class CityModel(Model):
    """
    Creates a model based on a city map.

    Args:
        N: Number of agents in the simulation
        seed: Random seed for the model
    """

    def __init__(self, N, seed=42):

        super().__init__(seed=seed)

        # Load the map dictionary. The dictionary maps the characters in the map file to the corresponding agent.
        dataDictionary = json.load(open("city_files/mapDictionary.json"))

        self.num_agents = N
        self.traffic_lights = []
        self.road_dir = {}      # celda -> sentido de la calle
        self.light_at = {}      # celda -> semaforo
        self.destinations = []  # celdas de destino

        # Load the map file. The map file is a text file where each character represents an agent.
        with open("city_files/2025_base.txt") as baseFile:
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

    def step(self):
        """Advance the model by one step."""
        self.agents.shuffle_do("step")
