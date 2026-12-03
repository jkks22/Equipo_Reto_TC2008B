# basandonos en la act A3 y su tablero de exploracion
# declaracion de ia: se uso ia para acomodar el codigo de la a3 y su tablero de exploracion a este proyecto
# descripcion: calcula las metricas del reto con el mapa 2026: matrices de estados, distancias y probabilidad,
# matriz del mapa, mapa de calor y contadores de autos durante 3000 steps.
import csv, argparse
import numpy
import matplotlib
matplotlib.use("Agg")
from matplotlib import pyplot
from pathlib import Path
from traffic_base.model import CityModel
from traffic_base.agent import Car

BASE = Path(__file__).resolve().parent
SALIDA = BASE / "metricas"
D_BASE = 1.0


# arma la matriz de estados: S[i, j] = 1 si un auto puede pasar de la celda i a la celda j.
def matrizEstados(modelo, celdas, indice):
	S = numpy.zeros((len(celdas), len(celdas)))
	for a, b in modelo.graph.edges:
		S[indice[a], indice[b]] = 1
	return S


# calcula la distancia entre todas las celdas transitables, una celda mide d_base.
def matrizDistancias(celdas):
	coordenadas = numpy.array(celdas, dtype=float)
	return D_BASE * numpy.linalg.norm(coordenadas[:, None, :] - coordenadas[None, :, :], axis=2)


# reparte la probabilidad por igual entre las celdas a donde puede ir cada celda.
def matrizProbabilidad(S):
	s_ = numpy.sum(S, axis=1, keepdims=True)
	return numpy.divide(S, s_, out=numpy.zeros_like(S), where=s_ > 0)


# clasifica un movimiento segun el sentido d en que viene el auto: derecho, derecha, izquierda, carril o destino.
def tipoMovimiento(modelo, d, desde, hasta):
	if hasta in modelo.destinations:
		return "destino"
	v = (hasta[0] - desde[0], hasta[1] - desde[1])
	if v == d:
		return "derecho"
	if v[0] * d[0] + v[1] * d[1] > 0:
		return "carril"
	return "izquierda" if d[0] * v[1] - d[1] * v[0] > 0 else "derecha"


# matriz del mapa: 0 edificio, 1 calle, 2 semaforo, 3 destino.
def matrizMapa(modelo):
	M = numpy.zeros((modelo.height, modelo.width))
	for (x, y) in modelo.road_dir:
		M[y, x] = 1
	for (x, y) in modelo.light_at:
		M[y, x] = 2
	for (x, y) in modelo.destinations:
		M[y, x] = 3
	return M


# corre la simulacion de mesa: los autos y las ambulancias son los agentes de traffic_base,
# el modelo los genera, los mueve y cuenta sus viajes; aqui solo se observa cada step.
def simular(modelo, steps):
	calor = numpy.zeros((modelo.height, modelo.width))
	contadores = []
	for _ in range(steps):
		modelo.step()
		for agente in modelo.agents.select(agent_type=Car):
			x, y = agente.cell.coordinate
			calor[y, x] += 1
		contadores.append({"tiempo": modelo.steps, "entrando": modelo.autosEntrando, "en_mapa": modelo.autosCirculando,
						   "llegados": modelo.autosLlegados, "total": modelo.autosGenerados})
		if not modelo.running:
			break
	return calor, contadores, modelo.movimientos, modelo.detenido, modelo.viajes, modelo.cedidos, modelo.esperas


# guarda una matriz como imagen, igual que en el tablero de exploracion.
def graficarMatriz(M, titulo, archivo, etiqueta):
	figura, eje = pyplot.subplots(figsize=(7, 6))
	imagen = eje.matshow(M, cmap="viridis")
	figura.colorbar(imagen, label=etiqueta)
	eje.set_title(titulo)
	figura.savefig(SALIDA / archivo, dpi=150, bbox_inches="tight")
	pyplot.close(figura)


# grafica el mapa de calor sobre el mapa, con los edificios en gris y los semaforos marcados.
def graficarCalor(modelo, calor, corridas, steps):
	figura, eje = pyplot.subplots(figsize=(8, 7))
	eje.imshow(numpy.where(matrizMapa(modelo) == 0, 0.8, numpy.nan), cmap="gray", vmin=0, vmax=1, origin="lower")
	transitables = numpy.ma.masked_where(matrizMapa(modelo) == 0, calor)
	imagen = eje.imshow(transitables, cmap="viridis", origin="lower", interpolation="nearest",
						norm=matplotlib.colors.PowerNorm(gamma=0.5, vmin=0, vmax=calor.max()))
	semaforos = numpy.array(sorted(modelo.light_at))
	eje.scatter(semaforos[:, 0], semaforos[:, 1], s=14, marker="s", facecolors="none", edgecolors="red", linewidths=0.8, label="Semaforos")
	figura.colorbar(imagen, label="Fraccion de steps ocupada")
	eje.legend(loc="upper right", fontsize=8)
	eje.set(title="Mapa de calor: ocupacion promedio en %d corridas de %d steps" % (corridas, steps), xlabel="x", ylabel="y")
	figura.savefig(SALIDA / "mapa_calor.png", dpi=150, bbox_inches="tight")
	pyplot.close(figura)


# grafica el promedio de los contadores de autos en el tiempo.
def graficarContadores(contadores, corridas):
	tiempo = [c["tiempo"] for c in contadores]
	figura, eje = pyplot.subplots(figsize=(9, 4.5))
	for clave, nombre in [("total", "Autos totales"), ("llegados", "Autos llegados"), ("en_mapa", "Autos en el mapa")]:
		eje.plot(tiempo, [c[clave] for c in contadores], label=nombre)
	eje.set(title="Autos durante la simulacion, promedio de %d corridas" % corridas, xlabel="Tiempo (steps)", ylabel="Autos")
	eje.legend()
	figura.savefig(SALIDA / "contadores.png", dpi=150, bbox_inches="tight")
	pyplot.close(figura)


# escribe los contadores y la tabla de probabilidad en los semaforos.
def escribirCsv(modelo, P, indice, contadores, movimientos):
	with open(SALIDA / "contadores.csv", "w", newline="", encoding="utf-8") as f:
		escritor = csv.DictWriter(f, fieldnames=["tiempo", "entrando", "en_mapa", "llegados", "total"])
		escritor.writeheader()
		escritor.writerows(contadores)
	# en cada semaforo: a donde puede ir el auto desde la celda del cruce que tiene adelante
	resumen = {}
	with open(SALIDA / "semaforos.csv", "w", newline="", encoding="utf-8") as f:
		escritor = csv.writer(f)
		escritor.writerow(["Semaforo", "Cruce", "Hacia", "Movimiento", "ProbabilidadTeorica", "VecesObservadas", "ProbabilidadObservada"])
		for semaforo, d in sorted(modelo.light_dir.items()):
			cruce = (semaforo[0] + d[0], semaforo[1] + d[1])
			if cruce not in indice:
				continue
			salidas = list(modelo.graph.successors(cruce))
			veces = sum(movimientos.get((semaforo, cruce, h), 0) for h in salidas)
			for hacia in salidas:
				tipo = tipoMovimiento(modelo, d, cruce, hacia)
				observadas = movimientos.get((semaforo, cruce, hacia), 0)
				resumen[tipo] = resumen.get(tipo, 0) + observadas
				escritor.writerow([semaforo, cruce, hacia, tipo, round(P[indice[cruce], indice[hacia]], 3), observadas,
								   round(observadas / veces, 3) if veces else ""])
	return resumen


# lee los argumentos, calcula las matrices, corre la simulacion y guarda las graficas.
def main():
	parser = argparse.ArgumentParser("Metricas", description="Metricas del reto de movilidad urbana")
	parser.add_argument("--Steps", default=3000, type=int, help="Steps de la simulacion")
	parser.add_argument("--Semilla", default=0, type=int, help="Semilla para repetir la corrida")
	parser.add_argument("--Corridas", default=10, type=int, help="Corridas que se promedian")
	parser.add_argument("--Estrategia", default="corta", choices=["corta", "congestion"], help="Estrategia de las graficas")
	parametros = parser.parse_args()
	SALIDA.mkdir(exist_ok=True)

	modelo = CityModel(0, seed=parametros.Semilla)
	celdas = sorted(modelo.graph.nodes)
	indice = {celda: i for i, celda in enumerate(celdas)}
	S = matrizEstados(modelo, celdas, indice)
	D = matrizDistancias(celdas)
	P = matrizProbabilidad(S)
	assert numpy.allclose(P[S.sum(axis=1) > 0].sum(axis=1), 1), "cada renglon de p debe sumar 1"

	graficarMatriz(S, "Matriz de estados", "matriz_estados.png", "1 = puede pasar")
	graficarMatriz(D, "Matriz de distancias", "matriz_distancias.png", "Distancia en celdas")
	graficarMatriz(P, "Matriz de probabilidad", "matriz_probabilidad.png", "Probabilidad")
	graficarMatriz(matrizMapa(modelo), "Matriz del mapa: 0 edificio, 1 calle, 2 semaforo, 3 destino", "matriz_mapa.png", "Tipo de celda")

	# corre varias corridas con cada estrategia y promedia, como en los experimentos de la a3
	resultados = {}
	for estrategia in ["corta", "congestion"]:
		calores, todos, movimientos, detenidas, viajes, cedidos = [], [], {}, 0, {"auto": [], "ambulancia": []}, 0
		esperas = {"auto": [], "ambulancia": []}
		for semilla in range(parametros.Semilla, parametros.Semilla + parametros.Corridas):
			calor, contadores, mov, detenido, via, ced, esp = simular(CityModel(0, seed=semilla, estrategia=estrategia), parametros.Steps)
			calores.append(calor / (contadores[-1]["tiempo"] or 1))
			todos.append(contadores)
			detenidas += detenido is not None
			cedidos += ced
			for tipo in viajes:
				viajes[tipo] += via[tipo]
				esperas[tipo] += esp[tipo]
			for clave, veces in mov.items():
				movimientos[clave] = movimientos.get(clave, 0) + veces
		largo = min(len(c) for c in todos)
		promedio = [{clave: (numpy.mean([c[t][clave] for c in todos]) if clave != "tiempo" else t)
					 for clave in ["tiempo", "entrando", "en_mapa", "llegados", "total"]} for t in range(largo)]
		resultados[estrategia] = (numpy.mean(calores, axis=0), promedio, movimientos, detenidas, viajes, cedidos, esperas)

	with open(SALIDA / "estrategias.csv", "w", newline="", encoding="utf-8") as f:
		escritor = csv.writer(f)
		escritor.writerow(["Estrategia", "AutosTotales", "AutosLlegados", "AutosEnMapa", "ViajeAutoPromedio", "ViajeAmbulanciaPromedio", "EsperaAutoPromedio", "EsperaAmbulanciaPromedio", "AmbulanciasLlegadas", "VecesQueCedieronPaso"])
		for estrategia, (_, promedio, _, _, viajes, cedidos, esperas) in resultados.items():
			u = promedio[-1]
			fila = [estrategia, u["total"], u["llegados"], u["en_mapa"], numpy.mean(viajes["auto"]), numpy.mean(viajes["ambulancia"]),
					numpy.mean(esperas["auto"]), numpy.mean(esperas["ambulancia"]),
					len(viajes["ambulancia"]) / parametros.Corridas, cedidos / parametros.Corridas]
			escritor.writerow([fila[0]] + [round(float(v), 2) for v in fila[1:]])

	# las graficas usan la estrategia elegida
	calor, promedio, movimientos, detenidas, _, _, _ = resultados[parametros.Estrategia]
	graficarCalor(modelo, calor, parametros.Corridas, parametros.Steps)
	graficarContadores(promedio, parametros.Corridas)
	resumen = escribirCsv(modelo, P, indice, [{k: round(v, 2) for k, v in c.items()} for c in promedio], movimientos)

	# resumen de la corrida con los datos que no estan en las otras tablas
	ultimo = promedio[-1]
	maximo = numpy.unravel_index(numpy.argmax(calor), calor.shape)
	pasaron = sum(resumen.values())
	with open(SALIDA / "resumen.csv", "w", newline="", encoding="utf-8") as f:
		escritor = csv.writer(f)
		escritor.writerow(["Metrica", "Valor"])
		escritor.writerows([
			["CeldasTransitables", len(celdas)],
			["MovimientosPosibles", int(S.sum())],
			["EstrategiaDeLasGraficas", parametros.Estrategia],
			["Corridas", parametros.Corridas],
			["Steps", parametros.Steps],
			["CorridasDetenidasPorFaltaDeEspacio", detenidas],
			["AutosTotales", round(float(ultimo["total"]), 2)],
			["AutosLlegados", round(float(ultimo["llegados"]), 2)],
			["AutosEnMapa", round(float(ultimo["en_mapa"]), 2)],
			["CeldaMasOcupada", "(%d, %d)" % (maximo[1], maximo[0])],
			["FraccionDeStepsOcupada", round(float(calor.max()), 3)],
			["VehiculosQuePasaronUnSemaforo", pasaron],
		] + [["PorcentajeDespuesDeSemaforo_" + t, round(100 * n / pasaron, 1)] for t, n in sorted(resumen.items())])
	print("Graficas y tablas en", SALIDA)


if __name__ == "__main__":
	main()
