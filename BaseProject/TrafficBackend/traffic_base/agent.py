from mesa.discrete_space import CellAgent, FixedAgent
import math

def add(a, b):
    return (a[0] + b[0], a[1] + b[1])

class Car(CellAgent):
    """
    auto que va por su ruta del grafo de calles hasta un destino al azar
    """
    def __init__(self, model, cell):
        """
        Creates a new random agent.
        Args:
            model: Model reference for the agent
            cell: The initial position of the agent
        """
        super().__init__(model)
        self.cell = cell
        # celdas que avanza por step, si se detiene en rojo y como elige su ruta
        self.velocidad = 1
        self.respetaSemaforo = True
        self.estrategia = model.estrategia
        # True si ya uso su step para cambiarse de carril y dejar pasar a una ambulancia
        self.cedio = False
        # lado hacia donde regresa cuando la ambulancia ya paso y sentido de la calle en que cedio
        self.regresar = None
        self.sentidoCedio = None
        # celda de donde venia, para contar los movimientos en los semaforos
        self.anterior = None
        # True si en este step se detuvo porque la celda siguiente estaba ocupada
        self.bloqueado = False
        self.inicio = model.steps
        self.destino = self.random.choice(model.destinations)
        self.largo = model.largo(cell.coordinate, self.destino)
        self.ruta = model.ruta(cell.coordinate, self.destino, self.estrategia)

    def moverA(self, coord):
        """pasa el auto a la celda coord"""
        self.anterior = self.cell.coordinate
        self.cell = self.model.grid[coord]

    def avanzar(self):
        """avanza a la siguiente celda de su ruta, regresa False si tiene que esperar"""
        siguiente = self.ruta[0]
        semaforo = self.model.light_at.get(siguiente)
        if self.respetaSemaforo and semaforo is not None and not semaforo.state:
            return False
        if self.model.ocupada(siguiente):
            # con la estrategia congestion el auto busca otra ruta cuando se atora
            if self.estrategia == "congestion":
                self.ruta = self.model.ruta(self.cell.coordinate, self.destino, self.estrategia)
            self.bloqueado = True
            return False
        clave = (self.anterior, self.cell.coordinate, siguiente)
        self.model.movimientos[clave] = self.model.movimientos.get(clave, 0) + 1
        self.moverA(siguiente)
        self.ruta.pop(0)
        return True

    def cambiarCarril(self, lado):
        """avanza en diagonal al carril de lado si el grafo lo permite, esta libre y desde ahi llega a su destino"""
        c = self.cell.coordinate
        d = self.model.dir_of(c)
        destino = add(add(c, d), lado)
        if (not self.model.graph.has_edge(c, destino) or self.model.ocupada(destino)
                or not self.model.hayRuta(destino, self.destino)):
            return False
        self.moverA(destino)
        self.ruta = self.model.ruta(destino, self.destino, self.estrategia)
        return True

    def cederPaso(self):
        """se pasa en diagonal al carril de al lado para dejar pasar a una ambulancia"""
        if self.cedio:
            return False
        d = self.model.dir_of(self.cell.coordinate)
        for lado in [(d[1], d[0]), (-d[1], -d[0])]:
            if self.cambiarCarril(lado):
                self.cedio = True
                self.regresar = (-lado[0], -lado[1])
                self.sentidoCedio = d
                self.model.cedidos += 1
                return True
        return False

    def ambulanciaDetras(self):
        """regresa True si hay una ambulancia en el carril original, al lado del auto o hasta 3 celdas detras"""
        d = self.sentidoCedio
        original = add(self.cell.coordinate, self.regresar)
        return any(self.model.ocupada((original[0] - d[0] * k, original[1] - d[1] * k), Ambulance) for k in range(4))

    def llegar(self):
        """guarda su viaje y sale del mapa"""
        tipo = "ambulancia" if isinstance(self, Ambulance) else "auto"
        # el vehiculo avanza en el mismo step en que entra, por eso se suma 1
        viaje = self.model.steps - self.inicio + 1
        espera = viaje - math.ceil(self.largo / self.velocidad)
        assert espera >= 0, "nadie llega antes que su ruta mas corta"
        self.model.viajes[tipo].append(viaje)
        self.model.esperas[tipo].append(espera)
        if tipo == "auto":
            self.model.autosLlegados += 1
        self.remove()

    def step(self):
        """ 
        avanza hasta velocidad celdas de su ruta y sale del mapa al llegar a su destino
        """
        self.bloqueado = False
        # cambiarse de carril ocupa el step del auto
        if self.cedio:
            self.cedio = False
            return
        if self.regresar:
            if self.model.dir_of(self.cell.coordinate) != self.sentidoCedio:
                # la calle dio vuelta, ya no hay carril original
                self.regresar = None
            elif not self.ambulanciaDetras():
                # la ambulancia ya paso: regresa en diagonal a su carril
                if self.cambiarCarril(self.regresar):
                    self.regresar = None
                    if not self.ruta:
                        self.llegar()
                    return
            elif self.ruta[0] == add(add(self.cell.coordinate, self.sentidoCedio), self.regresar):
                # mientras pasa la ambulancia sigue derecho en su carril en vez de regresar;
                # si no puede, sigue su ruta, asi nunca se queda esperando a la ambulancia
                adelante = add(self.cell.coordinate, self.sentidoCedio)
                if (self.model.graph.has_edge(self.cell.coordinate, adelante) and not self.model.ocupada(adelante)
                        and self.model.hayRuta(adelante, self.destino)):
                    self.moverA(adelante)
                    self.ruta = self.model.ruta(adelante, self.destino, self.estrategia)
                    if not self.ruta:
                        self.llegar()
                    return
        for _ in range(self.velocidad):
            if not self.avanzar():
                return
            if not self.ruta:
                self.llegar()
                return

class Ambulance(Car):
    """
    ambulancia: un auto que avanza 2 celdas por step, no se detiene en rojo, va por la ruta mas corta
    y los autos que tiene en las 3 celdas siguientes de su ruta se cambian de carril
    """
    def __init__(self, model, cell):
        super().__init__(model, cell)
        self.velocidad = 2
        self.respetaSemaforo = False
        self.estrategia = "corta"
        self.ruta = model.ruta(cell.coordinate, self.destino, self.estrategia)

    def step(self):
        for coord in self.ruta[:3]:
            for agente in list(self.model.grid[coord].agents):
                if isinstance(agente, Car) and not isinstance(agente, Ambulance):
                    agente.cederPaso()
        super().step()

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
