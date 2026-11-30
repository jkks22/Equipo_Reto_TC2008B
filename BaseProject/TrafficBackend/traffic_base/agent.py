from mesa.discrete_space import CellAgent, FixedAgent
import networkx as nx

# Direction vectors in grid coordinates. "Up" increases y, matching the way the
# map file is loaded in model.py (row 0 of the file is the top of the city).
DIRECTIONS = {
    "Up": (0, 1),
    "Down": (0, -1),
    "Left": (-1, 0),
    "Right": (1, 0),
}


def add(a, b):
    return (a[0] + b[0], a[1] + b[1])


class Vehicle(CellAgent):
    """
    Base class for everything that drives on the roads (cars and ambulances).
    Handles destination selection, route planning and basic occupancy checks.
    """

    # Steps a vehicle waits behind another one before looking for another route
    PATIENCE = 3

    def __init__(self, model, cell):
        super().__init__(model)
        self.cell = cell
        self.destination = None
        self.path = []
        self.blocked_steps = 0

    @property
    def coord(self):
        return self.cell.coordinate

    def cell_has_vehicle(self, cell):
        """True when another vehicle is already standing in the cell."""
        return any(
            isinstance(a, Vehicle) and a is not self for a in cell.agents
        )

    def pick_destination(self, exclude=None):
        options = [d for d in self.model.destinations if d != exclude]
        self.destination = self.random.choice(options)

    def plan(self):
        """Shortest route from the current position to the destination."""
        try:
            self.path = nx.shortest_path(
                self.model.road_graph, self.coord, self.destination, weight="weight"
            )
        except (nx.NetworkXNoPath, nx.NodeNotFound):
            self.path = []
        self.blocked_steps = 0
        return self.path

    def reroute(self, blocked):
        """
        Plans a new route that avoids the `blocked` cell. This breaks the
        deadlocks where two vehicles each wait for the other one's cell (for
        example, two cars in parallel lanes that both want to switch lanes).
        Keeps the current route when there is no alternative.
        """
        self.blocked_steps = 0
        graph = nx.subgraph_view(
            self.model.road_graph, filter_node=lambda n: n != blocked
        )
        try:
            self.path = nx.shortest_path(
                graph, self.coord, self.destination, weight="weight"
            )
        except (nx.NetworkXNoPath, nx.NodeNotFound):
            return False
        return True

    def lane_change(self, avoid=frozenset()):
        """
        Moves sideways to a free parallel lane that goes in the same direction.
        Cells in `avoid` are never used. Returns True if the vehicle moved.
        """
        direction = self.model.road_dirs.get(self.coord)
        if direction is None:  # traffic lights have no lanes
            return False

        sides = [(-direction[1], direction[0]), (direction[1], -direction[0])]
        self.random.shuffle(sides)
        for side in sides:
            target = add(self.coord, side)
            if self.model.road_dirs.get(target) != direction:
                continue
            if target in avoid:
                continue
            target_cell = self.model.grid[target]
            if self.cell_has_vehicle(target_cell):
                continue
            self.cell = target_cell
            self.plan()
            return True
        return False


class Car(Vehicle):
    """
    Car agent. Follows the roads towards a random destination, waits at red
    traffic lights and never enters an occupied cell. When an ambulance with
    its siren on is coming up behind it, it moves to the other lane so the
    ambulance can go through.
    """

    def __init__(self, model, cell):
        super().__init__(model, cell)
        self.yielding = False
        self.pick_destination()
        self.plan()

    def step(self):
        """
        Yield to an ambulance if needed, otherwise advance along the route.
        """
        self.yielding = self.coord in self.model.emergency_cells

        if self.yielding:
            # Get out of the ambulance's way. If there is no free lane the car
            # keeps driving, which also clears the road ahead of the ambulance.
            if self.lane_change(avoid=self.model.emergency_cells):
                return

        self.advance()

    def advance(self):
        if not self.path or self.path[0] != self.coord:
            if not self.plan():
                return

        if len(self.path) < 2:
            self.arrive()
            return

        next_pos = self.path[1]
        if next_pos == self.destination:
            self.arrive()
            return

        next_cell = self.model.grid[next_pos]
        if self.cell_has_vehicle(next_cell):
            self.blocked_steps += 1
            if self.blocked_steps >= self.PATIENCE:
                self.reroute(next_pos)
            return
        if any(isinstance(a, Traffic_Light) and not a.state for a in next_cell.agents):
            self.blocked_steps = 0
            return  # red light

        self.cell = next_cell
        self.path.pop(0)
        self.blocked_steps = 0

    def arrive(self):
        """Reached the destination: reappear somewhere else with a new goal."""
        self.model.arrived_cars += 1
        self.cell = self.model.random_free_road_cell()
        self.pick_destination()
        self.plan()


class Ambulance(Vehicle):
    """
    Ambulance agent. Drives faster than cars, ignores red lights and keeps its
    siren on. Every step it announces the road it is about to use (the
    "corridor"); cars standing in the corridor move to another lane.
    """

    def __init__(self, model, cell, speed=2, look_ahead=8):
        super().__init__(model, cell)
        self.speed = speed
        self.look_ahead = look_ahead
        self.siren = True
        self.pick_destination()
        self.plan()

    def corridor(self):
        """Cells the ambulance will use next, announced to the other drivers."""
        if self.path and self.path[0] == self.coord:
            return self.path[1 : 1 + self.look_ahead]
        return []

    def step(self):
        for _ in range(self.speed):
            if not self.move():
                break

    def move(self):
        """Advance one cell. Returns False when the ambulance cannot continue."""
        if not self.path or self.path[0] != self.coord:
            if not self.plan():
                self.pick_destination(exclude=self.destination)
                return False

        if len(self.path) < 2 or self.path[1] == self.destination:
            # Arrived at the hospital, so head to the next one.
            self.model.ambulance_trips += 1
            self.pick_destination(exclude=self.destination)
            self.plan()
            return True

        next_cell = self.model.grid[self.path[1]]
        if self.cell_has_vehicle(next_cell):
            # Slow vehicle ahead: overtake through the other lane if possible.
            if self.lane_change():
                return True
            self.blocked_steps += 1
            if self.blocked_steps >= self.PATIENCE:
                self.reroute(self.path[1])
            return False

        self.cell = next_cell  # red lights do not stop an ambulance
        self.path.pop(0)
        self.blocked_steps = 0
        return True


class Traffic_Light(FixedAgent):
    """
    Traffic light. Where the traffic lights are in the grid.
    """
    def __init__(self, model, cell, state = False, timeToChange = 10):
        """
        Creates a new Traffic light.
        Args:
            model: Model reference for the agent
            cell: The initial position of the agent
            state: Whether the traffic light is green or red
            timeToChange: After how many step should the traffic light change color
        """
        super().__init__(model)
        self.cell = cell
        self.state = state
        self.timeToChange = timeToChange

    def step(self):
        """
        To change the state (green or red) of the traffic light in case you consider the time to change of each traffic light.
        """
        if self.model.steps % self.timeToChange == 0:
            self.state = not self.state

class Destination(FixedAgent):
    """
    Destination agent. Where each car should go.
    """
    def __init__(self, model, cell):
        """
        Creates a new destination agent
        Args:
            model: Model reference for the agent
            cell: The initial position of the agent
        """
        super().__init__(model)
        self.cell = cell

class Obstacle(FixedAgent):
    """
    Obstacle agent. Just to add obstacles to the grid.
    """
    def __init__(self, model, cell):
        """
        Creates a new obstacle.

        Args:
            model: Model reference for the agent
            cell: The initial position of the agent
        """
        super().__init__(model)
        self.cell = cell

class Road(FixedAgent):
    """
    Road agent. Determines where the cars can move, and in which direction.
    """
    def __init__(self, model, cell, direction= "Left"):
        """
        Creates a new road.
        Args:
            model: Model reference for the agent
            cell: The initial position of the agent
        """
        super().__init__(model)
        self.cell = cell
        self.direction = direction
