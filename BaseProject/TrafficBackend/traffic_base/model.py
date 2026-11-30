from mesa import Model
from mesa.discrete_space import OrthogonalMooreGrid
import networkx as nx
from .agent import *
import json


class CityModel(Model):
    """
    Creates a model based on a city map.

    Args:
        N: Number of cars in the simulation
        seed: Random seed for the model
        n_ambulances: Number of ambulances driving around the city
    """

    def __init__(self, N, seed=42, n_ambulances=1):

        super().__init__(seed=seed)

        # Load the map dictionary. The dictionary maps the characters in the map file to the corresponding agent.
        dataDictionary = json.load(open("city_files/mapDictionary.json"))

        self.num_agents = N
        self.n_ambulances = n_ambulances
        self.traffic_lights = []

        # Map information used for route planning
        self.road_dirs = {}  # (x, y) -> direction vector of the road
        self.light_coords = set()
        self.destinations = []

        # Cells announced by the ambulances' sirens (cars must leave them)
        self.emergency_cells = set()

        # Simple statistics
        self.arrived_cars = 0
        self.ambulance_trips = 0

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
                        self.road_dirs[cell.coordinate] = DIRECTIONS[dataDictionary[col]]

                    elif col in ["S", "s"]:
                        agent = Traffic_Light(
                            self,
                            cell,
                            False if col == "S" else True,
                            int(dataDictionary[col]),
                        )
                        self.traffic_lights.append(agent)
                        self.light_coords.add(cell.coordinate)

                    elif col == "#":
                        agent = Obstacle(self, cell)

                    elif col == "D":
                        agent = Destination(self, cell)
                        self.destinations.append(cell.coordinate)

        self.build_road_graph()

        # Cars start on random free road cells, ambulances too.
        for _ in range(N):
            Car(self, self.random_free_road_cell())
        for _ in range(n_ambulances):
            Ambulance(self, self.random_free_road_cell())

        self.running = True

    def build_road_graph(self):
        """
        Builds the directed graph used to plan routes. Nodes are cells, edges
        are the moves a vehicle may make: forward along the road, sideways to a
        parallel lane going the same way, a turn onto a side street, and onto a
        destination next to it.
        """
        roads = self.road_dirs
        passable = set(roads) | self.light_coords
        dests = set(self.destinations)
        G = nx.DiGraph()

        for pos, d in roads.items():
            # Forward (never against the flow of the next road)
            front = add(pos, d)
            if front in passable and roads.get(front) != (-d[0], -d[1]):
                G.add_edge(pos, front, weight=1.0)

            for side in [(-d[1], d[0]), (d[1], -d[0])]:
                neighbor = add(pos, side)
                flow = roads.get(neighbor)
                if flow == d:
                    # Parallel lane going the same way. Slightly more
                    # expensive, so routes only change lanes when they have to.
                    G.add_edge(pos, neighbor, weight=1.5)
                elif flow == side:
                    # Side street that leads away from us: a turn.
                    G.add_edge(pos, neighbor, weight=1.0)

            # Any road next to a destination can reach it
            for step in DIRECTIONS.values():
                neighbor = add(pos, step)
                if neighbor in dests:
                    G.add_edge(pos, neighbor, weight=1.0)

        # A traffic light continues in the direction of the road that enters it
        for pos in self.light_coords:
            for d in DIRECTIONS.values():
                behind = (pos[0] - d[0], pos[1] - d[1])
                front = add(pos, d)
                if (
                    roads.get(behind) == d
                    and front in passable
                    and roads.get(front) != (-d[0], -d[1])
                ):
                    G.add_edge(pos, front, weight=1.0)

        self.road_graph = G

    def random_free_road_cell(self):
        """Random road cell (not a traffic light) without any vehicle in it."""
        free = [
            c
            for c in self.road_dirs
            if not any(isinstance(a, Vehicle) for a in self.grid[c].agents)
        ]
        return self.grid[self.random.choice(free)]

    def step(self):
        """Advance the model by one step."""
        for light in self.traffic_lights:
            light.step()

        # Ambulances announce the road they are about to use
        ambulances = self.agents_by_type.get(Ambulance)
        self.emergency_cells = set()
        if ambulances:
            for ambulance in ambulances:
                self.emergency_cells.update(ambulance.corridor())

        # Cars react to the sirens first, then the ambulances move
        cars = self.agents_by_type.get(Car)
        if cars:
            cars.shuffle_do("step")
        if ambulances:
            ambulances.do("step")
