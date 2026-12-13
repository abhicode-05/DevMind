import { parentPort, workerData } from 'node:worker_threads'
import { dependencyGraph } from './graph.js'

parentPort.postMessage(dependencyGraph(workerData))
